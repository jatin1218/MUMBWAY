"""Read-only Grafana and Prometheus checks, no bookings created."""

import json
from urllib.request import urlopen
from urllib.parse import urlencode


def read(port, path):
    with urlopen(f"http://127.0.0.1:{port}" + path, timeout=8) as r:
        return json.load(r)


def query(expr):
    rows = read(9090, "/api/v1/query?" + urlencode(dict(query=expr)))["data"]["result"]
    if not rows:
        raise SystemExit(
            "No samples for " + expr + ". Check http://localhost:9090/targets"
        )
    return float(rows[0]["value"][1])


print(read(3000, "/api/dashboards/uid/mumbway-sales")["dashboard"]["title"])
for job in ["planner", "risk"]:
    if query('up{job="' + job + '"}') != 1:
        raise SystemExit(job + " scrape failed. See http://localhost:9090/targets")
for name, expr in [
    ("Mumbway INR 10 tickets", 'sum(mw_issued_by_fare{fare="10"})'),
    ("Mumbway net INR", 'sum(rail_revenue_inr{job="planner"})'),
    ("Corridor net INR", 'sum(rail_revenue_inr{job="risk"})'),
    ("User INR", 'sum(rail_sales_inr{origin="user"})'),
    ("Simulator INR", 'sum(rail_sales_inr{origin="simulator"})'),
    ("Combined net INR", "sum(rail_sales_inr)"),
    ("Paid without ticket INR", "sum(rail_risk_inr)"),
    ("Failed Mumbway payments", 'sum(mw_bookings{state="PAYMENT_FAILED"})'),
]:
    print(name, query(expr))
