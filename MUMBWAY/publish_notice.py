"""Publish a local, time-limited demo railway bulletin from the project root."""
import argparse
import os
from datetime import datetime, timedelta, timezone
import httpx
from dotenv import load_dotenv

def main():
    load_dotenv()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("station",help="Station code, e.g. ADH")
    parser.add_argument("message")
    parser.add_argument("--cancel",metavar="TRAIN",default="",help="Publish a cancellation instead of a mega block")
    parser.add_argument("--minutes",type=int,default=60)
    parser.add_argument("--start",type=lambda s: datetime.strptime(s,"%Y-%m-%d %H:%M"),help="IST, YYYY-MM-DD HH:MM")
    args=parser.parse_args()
    key=os.getenv("OPERATOR_KEY")
    if not key or args.minutes<=0:
        parser.error("Set OPERATOR_KEY in .env and provide positive minutes.")
    ist=timezone(timedelta(hours=5,minutes=30))
    ts=int((args.start.replace(tzinfo=ist) if args.start else datetime.now(ist)).timestamp())
    result=httpx.post("http://127.0.0.1:8080/api/v1/commute/notice",trust_env=False,
        headers={"X-Operator-Key":key},json=dict(
            station=args.station,kind="Cancellation" if args.cancel else "Mega block",
            train=args.cancel,starts=ts,ends=ts+args.minutes*60,message=args.message))
    result.raise_for_status()
    print("Local demo bulletin published",result.json()["id"])

if __name__=="__main__":
    main()
