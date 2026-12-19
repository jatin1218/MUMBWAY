from datetime import datetime, timedelta
import time, httpx, hashlib
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, ConfigDict
from prometheus_client import Counter, Histogram
from .commerce import registry, google_limit
from .multimodal import names, metro, IST, M, plan
from . import providers
from .store import env
from .security import passenger
from .telemetry import tracer, outcome

router = APIRouter(prefix="/smart-routes")
requests = Counter(
    "mw_routes", "Independent searches", ["outcome", "scope"], registry=registry
)
duration = Histogram(
    "mw_routes_seconds", "Independent search latency", registry=registry
)
checks = Counter("mw_rechecks", "Connection reviews", ["result"], registry=registry)
alternatives = Counter(
    "mw_options", "Route evidence", ["confidence"], registry=registry
)


def enabled():
    return env("SMART_ROUTES_ENABLED", "false").lower() == "true"


def google():
    return (
        enabled()
        and env("SMART_ROUTES_GOOGLE_ENABLED", "false").lower() == "true"
        and bool(env("GOOGLE_MAPS_API_KEY"))
    )


def guard(u):
    if not enabled():
        raise HTTPException(404, "Smart Routes disabled")
    if not providers.reserve("smart:" + hashlib.sha256(u.encode()).hexdigest(), 90):
        raise HTTPException(429, "Wait a minute before searching again")


class Search(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: str = Field(max_length=70)
    destination: str = Field(max_length=70)
    departure_at: datetime | Literal["now"] = "now"
    preference: Literal["fastest", "walk", "transfers", "fare"] = "fastest"
    allowed_modes: list[Literal["metro", "rail", "walk"]] = Field(
        default_factory=lambda: ["rail", "metro", "walk"], max_length=3, min_length=1
    )
    selected_id: str = Field("", max_length=32)
    consent: bool = False

    def validate_trip(self):
        now = datetime.now(IST)
        when = now if self.departure_at == "now" else self.departure_at
        if not when.tzinfo or not now - timedelta(
            minutes=15
        ) <= when <= now + timedelta(days=7):
            raise HTTPException(422, "Select now or a time within seven days")
        if self.source == self.destination or any(
            x not in names
            or ("metro" if x in metro else "rail") not in self.allowed_modes
            for x in (self.source, self.destination)
        ):
            raise HTTPException(
                422, "Choose two distinct, supported stations and modes"
            )
        return when.astimezone(IST)


@router.get("/capabilities")
def capabilities(u=Depends(passenger)):
    return dict(
        enabled=enabled(),
        google=google(),
        railradar=bool(env("RAILRADAR_API_KEY")),
        version=M["version"],
        metro="Network only",
        rail="Archived and sample",
        fare="Unavailable",
    )


@router.get("/stations")
def stations(q: str = Query("", max_length=64), u=Depends(passenger)):
    guard(u)
    return [
        dict(id=k, name=n, mode="Metro 1" if k in metro else "Rail")
        for k, n in names.items()
        if q.lower() in (n + " " + k).lower()
    ][:180]


def observation(num, reports):
    r = providers.live("trains", num)
    if (
        r.get("freshness") not in ("reported", "cached")
        or r.get("age_seconds", 999) > 120
    ):
        return {}
    body = r.get("report")
    if not isinstance(body, dict):
        return {}
    date = body.get("journeyDate") or body.get("startDate")
    if str(date)[:10] != datetime.now(IST).date().isoformat():
        return {}
    reports[num] = dict(freshness=r["freshness"], age=r["age_seconds"])
    if str(body.get("status")).lower() in ("cancelled", "canceled"):
        return {num: None}
    delay = body.get("delayMinutes", body.get("delayInMinutes"))
    return {num: delay} if type(delay) == int and 0 <= delay <= 240 else {}


def run(s, u, recheck=False):
    guard(u)
    with tracer.start_as_current_span("validate trip", record_exception=False):
        when = s.validate_trip()

    def compute(delays):
        rows = plan(
            s.source,
            s.destination,
            when,
            s.preference,
            "metro" not in s.allowed_modes,
            delays,
        )
        return [x for x in rows if all(l["mode"] in s.allowed_modes for l in x["legs"])]

    with duration.time():
        rows = compute({})
    review = ""
    delays = {}
    reports = {}
    if recheck:
        old = next((r for r in rows if r["id"] == s.selected_id), None)
        if (
            old
            and env("RAILRADAR_API_KEY")
            and abs((when - datetime.now(IST)).total_seconds()) < 900
        ):
            for l in [x for x in old["legs"] if x.get("train")][:2]:
                try:
                    delays.update(observation(l["train"], reports))
                except Exception:
                    continue
        if delays:
            rows = compute(delays)
            review = "unchanged" if old in rows else "rerouted"
        else:
            review = "unavailable"
        checks.labels(review).inc()
    requests.labels(
        "found" if rows else "empty", "mixed" if "metro" in s.allowed_modes else "rail"
    ).inc()
    for row in rows:
        alternatives.labels(row["confidence"]).inc()
    return dict(
        options=rows,
        version=M["version"],
        departure=when.isoformat(),
        review=review,
        reported_delays=delays,
        reports=reports,
        note="Rail times project archived or sample halts onto IST. No verified Metro departures or through fares. Walking times are assumptions. Separate tickets required.",
    )


@router.post("/search")
def search(s: Search, u=Depends(passenger)):
    return run(s, u)


@router.post("/recheck")
def recheck(s: Search, u=Depends(passenger)):
    return run(s, u, True)


@router.post("/provider-suggestions")
def suggestions(s: Search, response: Response, u=Depends(passenger)):
    response.headers["Cache-Control"] = "no-store"
    guard(u)
    when = s.validate_trip()
    if not google() or not s.consent:
        return dict(status="disabled", options=[])
    limit = google_limit()
    if not providers.reserve("google:" + u, 3) or not providers.reserve(
        "google-global", limit, 86400
    ):
        return dict(status="quota", options=[])

    def address(k):
        return {
            "address": names[k]
            + (" Metro Station" if k in metro else " Railway Station")
            + ", Mumbai, India"
        }

    start = time.monotonic()
    try:
        r = httpx.post(
            "https://routes.googleapis.com/directions/v2:computeRoutes",
            headers={
                "X-Goog-Api-Key": env("GOOGLE_MAPS_API_KEY"),
                "X-Goog-FieldMask": "routes.duration,routes.legs.steps.transitDetails",
            },
            json=dict(
                origin=address(s.source),
                destination=address(s.destination),
                travelMode="TRANSIT",
                departureTime=when.isoformat(),
                computeAlternativeRoutes=True,
                transitPreferences={"allowedTravelModes": ["TRAIN", "RAIL", "SUBWAY"]},
            ),
            timeout=9,
        )
        r.raise_for_status()
        results = [
            dict(
                duration=x.get("duration"),
                lines=[
                    z["transitDetails"].get("transitLine", {}).get("name")
                    for leg in x.get("legs", [])
                    for z in leg.get("steps", [])
                    if z.get("transitDetails")
                ],
            )
            for x in r.json().get("routes", [])[:3]
        ]
        outcome("GoogleRoutes", "success", start)
        return dict(status="available" if results else "empty", options=results)
    except Exception as e:
        outcome("GoogleRoutes", "error", start, e)
        return dict(
            status=(
                "quota"
                if getattr(getattr(e, "response", None), "status_code", 0) == 429
                else "unavailable"
            ),
            options=[],
        )
