from contextlib import asynccontextmanager
from opentelemetry.trace import StatusCode, SpanKind
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator
from . import commerce
import threading, time, base64, re
from typing import Literal
from fastapi import FastAPI, APIRouter, Depends, HTTPException, Query, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from .store import env, tx, get, put, listing, engine, meta, records, pg, demo
from .security import passenger, guest, supabase, keys
from . import money, rail, providers, worker
from .telemetry import tracer, duration, count, logger


@asynccontextmanager
async def lifespan(app):
    if not pg:
        meta.create_all(engine)
    with tx() as db:
        put(db, "reference", rail.version, "service", rail.bundle())
        if rail.legacy:
            # Translate legacy station codes once, keeping signed tickets and orders immutable.
            for kind in ("saved-routes", "favourites"):
                rows = (
                    db.execute(records.select().where(records.c.kind == kind))
                    .mappings()
                    .all()
                )
                updates = []
                for row in rows:
                    obj = row["body"]
                    if "version" in obj:
                        continue
                    a, b = [
                        rail.legacy.get(obj[k], obj[k])
                        for k in ("source", "destination")
                    ]
                    if a not in rail.stations or b and b not in rail.stations:
                        continue
                    db.execute(
                        records.delete().where(
                            records.c.kind == kind, records.c.id == row["id"]
                        )
                    )
                    updates.append((a, b, row["owner"]))
                for a, b, u in updates:
                    i = a + "-" + b
                    put(
                        db,
                        kind,
                        u + ":" + i,
                        u,
                        dict(id=i, source=a, destination=b, version=rail.version),
                    )
        for name, rows in rail.fixture_rows.items():
            if get(db, "synthetic_" + name, rail.version, "fixtures", False) is None:
                put(db, "synthetic_" + name, rail.version, "fixtures", rows)
    stop = threading.Event()
    if env("OTEL_EXPORTER_OTLP_ENDPOINT"):
        from . import monitoring

        threading.Thread(target=monitoring.run, args=(stop,), daemon=True).start()
    if env("EMBED_WORKER", "true") == "true":
        threading.Thread(target=worker.run, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="Mumbway Demo", lifespan=lifespan)
api = APIRouter(prefix="/api/v1")


app.get("/metrics", include_in_schema=False)(commerce.metrics)


@app.middleware("http")
async def observe(request: Request, call_next):
    if not request.url.path.startswith("/api/"):
        return await call_next(request)
    if int(request.headers.get("content-length") or 0) > 32768:
        return JSONResponse({"detail": "Too large"}, 413)
    start = time.monotonic()
    parent = TraceContextTextMapPropagator().extract(
        {"traceparent": request.headers.get("traceparent", "")}
    )
    method = (
        request.method
        if request.method in ("GET", "POST", "PUT", "PATCH", "DELETE")
        else "OTHER"
    )
    with tracer.start_as_current_span(
        "api", kind=SpanKind.SERVER, context=parent, record_exception=False
    ) as span:
        try:
            response = await call_next(request)
        except Exception:
            path = getattr(request.scope.get("route"), "path", "other")
            duration.record(time.monotonic() - start, {"route": path, "status": 500})
            commerce.request(path, 500, time.monotonic() - start)
            span.set_attribute("http.response.status_code", 500)
            logger.error(
                '{"route":"%s","status":500,"trace":"%032x"}',
                path,
                span.get_span_context().trace_id,
            )
            raise
        path = getattr(request.scope.get("route"), "path", "other")
        span.update_name(method + " " + path)
        commerce.request(path, response.status_code, time.monotonic() - start)
        span.set_attribute("http.route", path)
        if response.status_code >= 400:
            span.set_status(StatusCode.ERROR)
        span.set_attribute("http.response.status_code", response.status_code)
        duration.record(
            time.monotonic() - start, {"route": path, "status": response.status_code}
        )
        if "/sync/" in path and response.status_code >= 400:
            count("offline_sync_failures")
        logger.info(
            '{"route":"%s","status":%s,"trace":"%032x"}',
            path,
            response.status_code,
            span.get_span_context().trace_id,
        )
        response.headers["Cache-Control"] = "no-store"
        return response


@app.get("/health/live")
def health():
    return {"ok": True}


@app.get("/health/ready")
def ready():
    with tx() as db:
        get(db, "reference", rail.version)
    return dict(
        source=rail.source,
        version=rail.version,
        stations=len(rail.stations),
        lines=len(rail.lines),
        segments=len(rail.edges),
        trains=len(rail.trains),
        fixtures=rail.fixtures,
        fixture_status=rail.stats,
        timetable_rows=sum(map(len, rail.trains.values())),
        track_features=len((rail.tracks or {}).get("features", [])),
    )


@api.get("/config")
def config():
    return dict(
        supabase=supabase,
        publishable=env("SUPABASE_PUBLISHABLE_KEY"),
        carto=env("CARTO_API_KEY"),
        demo=demo,
    )


@api.post("/auth/guest")
def session():
    return guest()


@api.post("/auth/session")
@api.get("/users/me")
def me(u=Depends(passenger)):
    with tx() as db:
        return get(db, "profile", u, u, False) or dict(id=u, name="Guest")


class Profile(BaseModel):
    name: str = Field(min_length=1, max_length=30)


@api.patch("/users/me")
def profile(f: Profile, u=Depends(passenger)):
    with tx() as db:
        return put(db, "profile", u, u, dict(id=u, name=f.name))


@api.get("/stations")
def search(
    q: str = "", line: str = "", language: str = "en", page: int = Query(1, ge=1)
):
    matches = {c for alias, c in rail.aliases.items() if q.upper() in alias}
    return [
        v
        for k, v in rail.stations.items()
        if k in matches and (not line or line in v["routes"])
    ][(page - 1) * 50 : page * 50]


@api.get("/stations/nearest")
def nearest(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
    limit: int = Query(5, ge=1, le=20),
):
    return sorted(
        [
            dict(s, km=rail.km(s, dict(latitude=latitude, longitude=longitude)))
            for s in rail.stations.values()
        ],
        key=lambda s: s["km"],
    )[:limit]


@api.get("/stations/{code}")
def station(code: str):
    return rail.stations[rail.resolve(code)]


@api.get("/routes/plan")
def route(
    source: str,
    destination: str,
    preference: Literal["shortest", "fewest"] = "shortest",
    avoid: str = "",
    via: str = "",
):
    return rail.plan(source, destination, preference, avoid, via)


@api.get("/routes/alternatives")
def alternatives(
    source: str,
    destination: str,
    via: str = "",
):
    p = rail.plan(source, destination, "shortest", via=via)
    out = [p]
    try:
        few = rail.plan(source, destination, "fewest", via=via)
        if few["stops"] != p["stops"]:
            out.append(few)
    except HTTPException:
        pass
    for line in dict.fromkeys(l["line"] for l in p["legs"]):
        if line == "Walk":
            continue
        try:
            alt = rail.plan(source, destination, "fewest", line, via=via)
            if all(existing["stops"] != alt["stops"] for existing in out):
                out.append(alt)
        except HTTPException:
            pass
    return out[:3]


@api.get("/trains")
def trains(q: str = "", page: int = Query(1, ge=1)):
    term = q.strip().upper()
    rows = []
    for n, t in rail.trains.items():
        if not t:
            continue
        frm, to = t[0]["code"], t[-1]["code"]
        label = " ".join(
            [n, frm, to, rail.stations[frm]["name"], rail.stations[to]["name"]]
        ).upper()
        if not term or term in label:
            rows.append(
                dict(
                    number=n,
                    from_code=frm,
                    to_code=to,
                    from_name=rail.stations[frm]["name"],
                    to_name=rail.stations[to]["name"],
                    stops=len(t),
                    sample=True,
                    source="sample",
                )
            )
    for n, t in rail.archive.items():
        if not t or n in rail.trains:
            continue
        frm, to = t[0]["code"], t[-1]["code"]
        label = " ".join(
            [n, frm, to, rail.stations[frm]["name"], rail.stations[to]["name"]]
        ).upper()
        if not term or term in label:
            rows.append(
                dict(
                    number=n,
                    from_code=frm,
                    to_code=to,
                    from_name=rail.stations[frm]["name"],
                    to_name=rail.stations[to]["name"],
                    stops=len(t),
                    sample=True,
                    source="archive",
                )
            )
    return rows[(page - 1) * 50 : page * 50]


@api.get("/trains/{number}/live")
def train(number: str, u=Depends(passenger)):
    if (
        not re.fullmatch("[0-9]{4,6}", number)
        or number not in rail.trains
        and number not in rail.additional
        and number not in ("90976", "90006")
    ):
        raise HTTPException(404, "Outside local catalogue")
    return providers.live("trains", number)


@api.get("/stations/{code}/live")
def board(code: str, u=Depends(passenger)):
    return providers.live("stations", rail.resolve(code))


@api.get("/tracks")
def tracks(lines_only: bool = False):
    if lines_only and rail.tracks:
        return {
            "type": "FeatureCollection",
            "features": [
                x
                for x in rail.tracks["features"]
                if x["geometry"]["type"] == "LineString"
                and x["properties"].get("railway") == "rail"
            ],
        }
    return rail.tracks or {"type": "FeatureCollection", "features": []}


@api.get("/disruptions")
def disruptions():
    return dict(synthetic=True, items=rail.incidents)


class VoiceInput(BaseModel):
    text: str = Field(min_length=1, max_length=300)


@api.post("/assistant/voice")
def interpret_voice(f: VoiceInput, u=Depends(passenger)):
    return providers.voice_request(f.text, u)


class Question(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    language: Literal["English", "Hindi", "Marathi"] = "English"
    source: str
    destination: str
    via: str = ""
    preference: Literal["shortest", "fewest"] = "shortest"


@api.post("/assistant/query")
def ask(f: Question, u=Depends(passenger)):
    return providers.assistant(
        f.question,
        f.language,
        rail.plan(f.source, f.destination, f.preference, via=f.via),
        u,
    )


class Saved(BaseModel):
    source: str
    destination: str = ""


@api.get("/favourites")
@api.get("/saved-routes")
def saved(request: Request, u=Depends(passenger)):
    with tx() as db:
        return listing(db, request.url.path.split("/")[-1], u)


@api.post("/favourites")
@api.post("/saved-routes")
def save(request: Request, f: Saved, u=Depends(passenger)):
    kind = request.url.path.split("/")[-1]
    a = rail.resolve(f.source)
    b = rail.resolve(f.destination) if kind == "saved-routes" else ""
    if a == b:
        raise HTTPException(422)
    i = a + "-" + b
    with tx() as db:
        return put(
            db,
            kind,
            u + ":" + i,
            u,
            dict(id=i, source=a, destination=b, version=rail.version),
        )


@api.delete("/favourites/{i}")
@api.delete("/saved-routes/{i}")
def remove(request: Request, i: str, u=Depends(passenger)):
    kind = request.url.path.split("/")[-2]
    with tx() as db:
        db.execute(
            records.delete().where(
                records.c.kind == kind,
                records.c.id == u + ":" + i,
                records.c.owner == u,
            )
        )
    return {"removed": True}


@api.get("/sync/bootstrap")
@api.get("/sync/changes")
def sync(cursor: str = "", u=Depends(passenger)):
    try:
        since = int(base64.urlsafe_b64decode(cursor)) if cursor else 0
    except Exception:
        raise HTTPException(422, "Invalid cursor")
    with tx() as db:
        return dict(
            cursor=base64.urlsafe_b64encode(str(time.time_ns()).encode()).decode(),
            version=rail.version,
            reference=None if cursor else rail.bundle(),
            tickets=listing(db, "ticket", u, limit=None, since=since),
            keys=keys,
            stars=listing(db, "favourites", u),
            saved=listing(db, "saved-routes", u),
        )


from . import commute

api.include_router(commute.router)
from . import wallet, smart_routes
api.include_router(wallet.router)
api.include_router(smart_routes.router)
api.include_router(money.router)
from . import onboard
api.include_router(onboard.router)
app.include_router(api)
app.mount("/", StaticFiles(directory="web", html=True))
