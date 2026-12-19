"""Route-scoped passenger reports, operational notices and observed platforms."""
from datetime import datetime, timezone, timedelta
from typing import Literal
from collections import Counter
import hashlib
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from . import rail, providers
from .store import tx, get, put, now, listing
from .security import operator, passenger

router = APIRouter(prefix="/commute")
IST = timezone(timedelta(hours=5, minutes=30))


class Crowd(BaseModel):
    source: str
    destination: str
    level: Literal["Light", "Moderate", "Busy"]


class Notice(BaseModel):
    station: str
    kind: Literal["Mega block", "Cancellation"]
    message: str = Field(min_length=3, max_length=300)
    starts: int
    ends: int
    train: str = Field("", pattern=r"^([0-9]{4,6})?$")


@router.post("/notice", dependencies=[Depends(operator)])
def publish(f: Notice):
    c = rail.resolve(f.station)
    if f.ends <= max(f.starts,now()) or (f.kind=="Cancellation" and not f.train):
        raise HTTPException(422,"Supply an active or upcoming interval and a train for cancellations")
    key = f"{c}-{f.kind}-{f.train}-{f.starts}"
    with tx() as db:
        return put(db,"commute-notice",key,"service",dict(f.model_dump(),station=c,id=key))


@router.post("/crowd")
def crowd(f: Crowd, u=Depends(passenger)):
    p = rail.plan(f.source,f.destination)
    k = "load:"+p["source"]+":"+p["destination"]
    with tx() as db:
        put(db,k,hashlib.sha256(u.encode()).hexdigest(),u,dict(at=now(),level=f.level))
    return {"accepted":True}


@router.get("/route")
def route(source:str,destination:str,via:str="",preference:Literal["shortest","fewest"]="shortest",u=Depends(passenger)):
    p=rail.plan(source,destination,preference,via=via)
    a,b=p["source"],p["destination"]
    ts=now()
    with tx() as db:
        recent=[v["level"] for v in listing(db,"load:"+a+":"+b,limit=None,since=(ts-900)*10**9) if v["at"]>ts-900]
        alerts=[v for v in listing(db,"commute-notice",limit=None) if v["station"] in p["stops"] and v["ends"]>ts and v["starts"]<=ts+86400]
    t=datetime.fromtimestamp(ts,IST)
    hour=t.hour
    estimate="Busy" if t.weekday()<5 and (8<=hour<11 or 17<=hour<21) else "Light" if hour<7 or hour>=22 else "Moderate"
    levels=["Light","Moderate","Busy"]
    if recent:
        estimate=levels[round(sum(levels.index(x) for x in recent)/len(recent))]
    return dict(level=estimate,reports=len(recent),notices=alerts,at=ts)


@router.get("/train")
def train(number:str,station:str,u=Depends(passenger)):
    c=rail.resolve(station)
    if not re.fullmatch(r"[0-9]{4,6}",number) or number not in rail.trains and number not in rail.additional and not number.startswith("94"):
        raise HTTPException(422,"Select a catalogued train")
    r=providers.live("trains",number)
    data=r.get("report")
    valid=r["freshness"] in ("reported","cached") and r.get("source")=="RailRadar" and isinstance(data,dict)
    d=data if valid else {}
    live=d.get("liveStatus") or d.get("live") or {}
    state=str(d.get("status") or d.get("runningStatus") or (live.get("status") if isinstance(live,dict) else "") or "").lower().replace("_"," ").replace("-"," ")
    pf=None
    for key in ("stations","stops","route","schedule","trainRoute","train"):
        rows=d.get(key)
        if isinstance(rows,dict):
            rows=rows.get("stations") or rows.get("stops") or rows.get("route")
        if not isinstance(rows,list): continue
        for s in rows:
            if not isinstance(s,dict): continue
            st=s.get("station") if isinstance(s.get("station"),dict) else {}
            code=str(s.get("stationCode") or s.get("code") or st.get("code") or st.get("stationCode") or "").upper()
            val=str(s.get("platformNumber") or s.get("platform") or "").strip()
            if rail.aliases.get(code,code)==c and re.fullmatch(r"[1-9][0-9]?[A-Za-z]?",val):
                pf=val
                break
        if pf: break
    k=number+"-"+c
    today=datetime.now(IST).date().isoformat()
    cancelled=state in ("cancelled","canceled","fully cancelled","fully canceled") or d.get("isCancelled") is True
    with tx() as db:
        history=get(db,"platform-history",k,"service",False) or {}
        if pf and not cancelled:
            history[today]=pf
            history=dict(sorted(history.items())[-14:])
            put(db,"platform-history",k,"service",history)
    previous=[v for day,v in history.items() if day!=today]
    best=Counter(previous).most_common(1)
    prediction=best[0][0] if len(previous)>=3 and best[0][1]>len(previous)/2 else None
    return dict(number=number,station=c,status=state or "Unknown",cancelled=cancelled,platform=None if cancelled else pf,prediction=prediction,days=len(previous),freshness=r["freshness"],retrieved=r.get("retrieved"))
