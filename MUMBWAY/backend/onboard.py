"""Short-lived passenger fixes. No location history or passenger ID is published."""
import asyncio
import json
import math
import os
import time
from functools import lru_cache
from secrets import token_hex
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from redis.asyncio import Redis
from redis.exceptions import RedisError, WatchError
from . import rail
from .security import passenger

router = APIRouter()
cache = Redis.from_url(os.getenv("ONBOARD_REDIS_URL", "redis://localhost:6379/0"),
                       decode_responses=True, socket_connect_timeout=2, socket_timeout=2)


@lru_cache(maxsize=512)
def route(number):
    stops = rail.trains.get(number) or rail.archive.get(number) or []
    return [(rail.stations[s["code"]]["latitude"], rail.stations[s["code"]]["longitude"])
            for s in stops if s["code"] in rail.stations]


def near_route(lat, lon, points):
    # Local approximation in metres along the Mumbai suburban corridors.
    for (a, b), (c, d) in zip(points, points[1:]):
        x, y = (lat-a)*111000, (lon-b)*105000
        dx, dy = (c-a)*111000, (d-b)*105000
        t = max(0, min(1, (x*dx + y*dy) / max(1, dx*dx + dy*dy)))
        if math.hypot(x-t*dx, y-t*dy) <= 750:
            return True
    return False


def validate(data, points, now):
    lat, lon, accuracy, stamp = (data.get(k) for k in ("lat", "lon", "accuracy", "at"))
    if not all(type(v) in (float, int) and abs(v) < 1e14 for v in (lat, lon, accuracy, stamp)):
        return None
    if not (0 < accuracy <= 150 and -5 <= now-stamp <= 15 and near_route(lat, lon, points)):
        return None
    return dict(lat=round(lat, 3), lon=round(lon, 3), at=min(now, stamp))


async def withdraw(key, owner):
    # A departing sender must never remove another phone's newer fix.
    async with cache.pipeline() as pipe:
        await pipe.watch(key)
        raw = await pipe.get(key)
        if raw and json.loads(raw)["owner"] == owner:
            pipe.multi()
            pipe.delete(key)
            try:
                await pipe.execute()
            except WatchError:
                pass


@router.websocket("/onboard/{number}")
async def onboard(ws: WebSocket, number: str):
    origin = urlsplit(ws.headers.get("origin", ""))
    if (origin.scheme not in ("http","https") or origin.netloc != ws.headers.get("host")
            or len(number) != 5 or not number.isdecimal() or len(route(number)) < 2):
        await ws.close(code=1008)
        return
    await ws.accept()
    key = "onboard:" + number
    owner = token_hex(16)
    sent = False
    try:
        token = await asyncio.wait_for(ws.receive_text(), 8)
        if len(token) > 8192:
            raise HTTPException(401)
        await asyncio.to_thread(passenger, "Bearer " + token)
        await ws.send_json({"ready": True})
        end = time.monotonic() + 1800
        last_write = -10
        while time.monotonic() < end:
            try:
                message = await asyncio.wait_for(ws.receive_text(), 2)
            except asyncio.TimeoutError:
                message = ""
            if message == "stop":
                if sent:
                    await withdraw(key, owner)
                    sent = False
            elif message:
                if len(message) > 512 or time.monotonic()-last_write < 2:
                    break
                last_write = time.monotonic()
                data = json.loads(message)
                fix = validate(data, route(number), time.time()) if isinstance(data, dict) else None
                if not fix:
                    await ws.send_json({"rejected": True})
                else:
                    await cache.set(key, json.dumps(dict(owner=owner, fix=fix)), ex=30)
                    sent = True
                    await ws.send_json({"accepted": True})
            raw = await cache.get(key)
            fix = json.loads(raw)["fix"] if raw else None
            if fix and time.time()-fix["at"] >= 30:
                fix = None
            await ws.send_json({"fix": fix})
        await ws.close(code=1000)
    except WebSocketDisconnect:
        pass
    except (ValueError, HTTPException, asyncio.TimeoutError, KeyError):
        await ws.close(code=1008)
    except RedisError:
        await ws.close(code=1013)
    finally:
        if sent:
            try:
                await withdraw(key, owner)
            except RedisError:
                pass  # TTL applies even during disconnects.
