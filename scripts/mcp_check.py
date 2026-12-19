"""Read-only connectivity proof through Grafana MCP. Uses only loopback."""

import json, httpx

c = httpx.Client(
    base_url="http://127.0.0.1:8000",
    trust_env=False,
    timeout=30,
    headers={"Accept": "application/json, text/event-stream"},
)


def rpc(method, params, idx):
    payload = dict(jsonrpc="2.0", method=method, params=params)
    if idx:
        payload["id"] = idx
    r = c.post("/mcp", json=payload)
    r.raise_for_status()
    if "mcp-session-id" in r.headers:
        c.headers["Mcp-Session-Id"] = r.headers["mcp-session-id"]
    if idx:
        obj = json.loads(
            next((s[5:] for s in r.text.splitlines() if s.startswith("data:")), r.text)
        )
        if "error" in obj:
            raise RuntimeError(obj["error"])
        return obj["result"]


def connect():
    info = rpc(
        "initialize",
        dict(
            protocolVersion="2025-06-18",
            capabilities={},
            clientInfo=dict(name="mumbway", version="1.0"),
        ),
        1,
    )
    c.headers["MCP-Protocol-Version"] = info["protocolVersion"]
    rpc("notifications/initialized", {}, None)
    return {x["name"]: x["inputSchema"] for x in rpc("tools/list", {}, 2)["tools"]}


def call(tool, args):
    out = rpc("tools/call", dict(name=tool, arguments=args), 3)
    if out.get("isError"):
        raise RuntimeError(out["content"])
    return out["content"]


if __name__ == "__main__":
    tools = connect()
    for name in [
        "query_prometheus",
        "query_loki_logs",
        "search_tempo_traces",
        "get_tempo_trace",
    ]:
        print(name, tools[name].get("required"))

    def query(tool, source, **params):
        result = call(tool, dict(datasourceUid=source, **params))
        value = json.loads(result[0]["text"])
        value.pop("exploreUrl", None)
        return value

    print(
        "INR at risk",
        query(
            "query_prometheus",
            "prometheus",
            expr="sum(rail_risk_inr)",
            queryType="instant",
        ),
    )
    print(
        "Gateway 5xx",
        query(
            "query_prometheus",
            "prometheus",
            expr='sum(increase(rail_requests_total{service="mock-gateway",status=~"5.."}[5m])) or vector(0)',
            queryType="instant",
        ),
    )
    for title, expr in [
        ("Net INR by source", "sum by(origin)(rail_sales_inr)"),
        ("Combined revenue", "sum(rail_sales_inr)"),
        ("Net INR by product", "sum by(product)(rail_revenue_inr)"),
        ("Mumbway tickets by fare", "mw_issued_by_fare"),
        ("Mumbway booking states", "sum by(state)(mw_bookings)"),
    ]:
        print(
            title,
            query("query_prometheus", "prometheus", expr=expr, queryType="instant"),
        )
    rows = query(
        "query_loki_logs",
        "loki",
        logql='{service_name=~"booking-service|mumbway-backend"} |~ "REFUND_REQUIRED|PENDING_CONFIRMATION|GATEWAY_FAILURE|PAYMENT_FAILED|ISSUANCE_PENDING"',
        limit=5,
    )
    ids = []
    for row in rows.get("data", []):
        print(row["line"])
        ids.append(json.loads(row["line"])["trace_id"])
    traces = query(
        "search_tempo_traces",
        "tempo",
        query='{ span.rail.event = "REFUND_REQUIRED" || span.rail.event = "PENDING_CONFIRMATION" }',
        limit=3,
    )
    for tr in traces.get("traces", []):
        print(
            "Trace", tr["traceID"], tr.get("durationMs"), "ms", tr.get("serviceStats")
        )
        ids.append(tr["traceID"])
    for tid in dict.fromkeys(ids):
        result = call("get_tempo_trace", dict(datasourceUid="tempo", trace_id=tid))
        print("Full waterfall retrieved", tid, len(result[0]["text"]), "characters")
