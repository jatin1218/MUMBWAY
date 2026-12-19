"""Run python ops/dashboard.py > ops/dashboard.json."""

import json

ds = {"type": "prometheus", "uid": "${DS_MUMBWAY}"}
panels = []
y = 0


def panel(title, typ, x, w, h):
    p = dict(
        id=len(panels) + 1, title=title, type=typ, gridPos=dict(x=x, y=y, w=w, h=h)
    )
    panels.append(p)
    return p


def row(title):
    global y
    panel(title, "row", 0, 24, 1).update(collapsed=False, panels=[])
    y += 1


def targets(p, series):
    p["datasource"] = ds
    instant = p["type"] == "stat"
    p["targets"] = [
        dict(
            refId=chr(65 + i),
            datasource=ds,
            expr=q,
            legendFormat=name,
            editorMode="code",
            instant=instant,
            range=not instant,
            format="time_series",
        )
        for i, (name, q) in enumerate(series)
    ]


def stat(
    title,
    x,
    w,
    q,
    unit="short",
    color="blue",
    limits=(),
    desc="",
    empty="No data",
    digits=0,
):
    p = panel(title, "stat", x, w, 4)
    targets(p, [(title, q)])
    p.update(
        description=desc,
        options=dict(
            colorMode="value",
            graphMode="none",
            textMode="value",
            justifyMode="center",
            reduceOptions=dict(calcs=["lastNotNull"], fields="", values=False),
        ),
        fieldConfig=dict(
            defaults=dict(
                unit=unit,
                noValue=empty,
                decimals=digits,
                color=dict(mode="thresholds"),
                thresholds=dict(
                    mode="absolute",
                    steps=[dict(color=c, value=v) for v, c in [(None, color), *limits]],
                ),
            ),
            overrides=[],
        ),
    )
    return p


def status(title, x, q, good, bad, empty):
    p = stat(title, x, 6, q, empty=empty)
    p["fieldConfig"]["defaults"]["mappings"] = [
        dict(
            type="value",
            options={
                "1": dict(text=good, color="green", index=0),
                "0": dict(text=bad, color="red", index=1),
            },
        )
    ]


def chart(title, x, w, series, unit="short", description=""):
    p = panel(title, "timeseries", x, w, 8)
    targets(p, series)
    p.update(
        description=description,
        fieldConfig=dict(
            defaults=dict(
                unit=unit,
                min=0,
                color=dict(mode="palette-classic"),
                custom=dict(
                    lineWidth=2, fillOpacity=9, showPoints="never", spanNulls=False
                ),
            ),
            overrides=[],
        ),
        options=dict(
            tooltip=dict(mode="multi", sort="desc"),
            legend=dict(
                showLegend=True,
                placement="bottom",
                displayMode="table",
                calcs=["lastNotNull"],
            ),
        ),
    )


def record(k):
    return (
        'max(mumbway_records{kind="'
        + k
        + '"} and on(instance,job) (mumbway_snapshot_ok == 1) and on(instance,job) (mumbway_heartbeat_seconds > time()-75))'
    )


def ratio(a, b):
    return f"100 * {a} / (({a} + {b}) > 0)"


def inc(name):
    return "sum(increase(mumbway_" + name + "_total[5m]))"


def rate(name):
    return "sum(rate(mumbway_" + name + "[5m]))"


def avg(name):
    return (
        rate(name + "_seconds_sum") + " / (" + rate(name + "_seconds_count") + " > 0)"
    )


api = "api_request_duration"
row("01   /   Service status")
status(
    "Backend heartbeat",
    0,
    "max(mumbway_heartbeat_seconds) > bool (time()-75)",
    "Reporting",
    "Stale",
    "No heartbeat",
)
status(
    "Database snapshot",
    6,
    "max(mumbway_snapshot_ok and on(instance,job) (mumbway_heartbeat_seconds > time()-75))",
    "Ready",
    "Failed",
    "No snapshot",
)
for i, name in enumerate(["RailRadar", "Gemini"]):
    label = '{provider="' + name + '"}'
    status(
        name + " · last call",
        12 + 6 * i,
        "max(mumbway_provider_last_ok"
        + label
        + " and on(instance,job,provider) (mumbway_provider_checked_seconds"
        + label
        + " > time()-900) and on(instance,job) (mumbway_heartbeat_seconds > time()-75))",
        "Succeeded",
        "Failed",
        "No recent call",
    )
y += 4
row("02   /   Passenger records · lifetime totals without test fixtures")
stat("Bookings", 0, 4, record("bookings"))
stat("Tickets issued", 4, 4, record("tickets"), color="green")
stat(
    "Payment success",
    8,
    4,
    ratio(record("captured"), record("failed")),
    "percent",
    "red",
    [(90, "orange"), (98, "green")],
    "Captured payments divided by captured plus failed payments.",
    "No decisions",
    1,
)
stat("Failed payments", 12, 4, record("failed"), color="green", limits=[(1, "orange")])
stat(
    "Unresolved payments",
    16,
    4,
    record("unresolved"),
    color="green",
    limits=[(1, "orange")],
)
stat(
    "Awaiting ticket",
    20,
    4,
    record("awaiting_ticket"),
    color="green",
    limits=[(1, "orange"), (5, "red")],
)
y += 4
chart(
    "Booking activity · rolling 5 min",
    0,
    12,
    [
        (n, inc(k))
        for n, k in [
            ("Bookings", "bookings"),
            ("Captured", "payment_success"),
            ("Failed", "payment_failure"),
            ("Issued", "ticket_issued"),
        ]
    ],
    description="Estimated counter increases. First events before the first export may be missed.",
)
chart(
    "Recovery queue · current records",
    12,
    12,
    [
        (n, record(k))
        for n, k in [
            ("Retrying", "retrying"),
            ("Manual review", "review"),
            ("Awaiting ticket", "awaiting_ticket"),
        ]
    ],
)
y += 8
stat("Recovered tickets", 0, 6, record("recovered"), color="green")
stat("Retrying", 6, 6, record("retrying"), color="green", limits=[(1, "orange")])
stat("Manual review", 12, 6, record("review"), color="green", limits=[(1, "red")])
stat(
    "Recovery rate",
    18,
    6,
    ratio(
        record("recovered"), "(" + record("retrying") + " + " + record("review") + ")"
    ),
    "percent",
    "orange",
    [(95, "green")],
    "Recovered divided by recovered, retrying and manual review jobs.",
    "No retries",
    1,
)
y += 4
row("03   /   API and database performance · rolling 5 min")
stat("Requests per second", 0, 6, rate(api + "_seconds_count"), "reqps", digits=2)
stat(
    "Mean API time",
    6,
    6,
    avg(api),
    "s",
    "green",
    [(0.5, "orange"), (2, "red")],
    digits=2,
)
stat(
    "Mean transaction time",
    12,
    6,
    avg("db_transaction"),
    "s",
    "green",
    [(0.2, "orange"), (1, "red")],
    "Includes connection, lock and commit time.",
    digits=3,
)
calls = rate(api + "_seconds_count")
stat(
    "HTTP 5xx",
    18,
    6,
    '100 * (sum(rate(mumbway_api_request_duration_seconds_count{status=~"5.."}[5m])) or ('
    + calls
    + " * 0)) / ("
    + calls
    + " > 0)",
    "percent",
    "green",
    [(1, "orange"), (5, "red")],
    digits=2,
)
y += 4


def percentile(q, labels="le"):
    return f"histogram_quantile({q}, sum by ({labels}) (rate(mumbway_api_request_duration_seconds_bucket[5m])))"


chart(
    "Response time · median and p95",
    0,
    12,
    [("Median", percentile(0.5)), ("p95", percentile(0.95)), ("Mean", avg(api))],
    "s",
)
chart(
    "Slowest API routes · p95",
    12,
    12,
    [("{{route}}", "topk(5," + percentile(0.95, "le,route") + ")")],
    "s",
)
y += 8
chart(
    "HTTP responses by status",
    0,
    12,
    [
        (
            "HTTP {{status}}",
            "sum by (status) (rate(mumbway_api_request_duration_seconds_count[5m]))",
        )
    ],
    "reqps",
)
chart(
    "Database transaction time",
    12,
    12,
    [
        ("Mean", avg("db_transaction")),
        (
            "p95",
            "histogram_quantile(0.95,sum by(le)(rate(mumbway_db_transaction_seconds_bucket[5m])))",
        ),
    ],
    "s",
)
y += 8
row("04   /   Providers and failures")
chart(
    "Last outbound call duration · rolling mean",
    0,
    12,
    [
        (
            "{{provider}}",
            "sum by(provider)(rate(mumbway_provider_request_seconds_sum[5m])) / sum by(provider)(rate(mumbway_provider_request_seconds_count[5m]))",
        )
    ],
    "s",
)
panels[-1]["title"] = "Outbound call duration · rolling mean"
chart(
    "Errors · rolling 5 min",
    12,
    12,
    [
        (n, inc(k))
        for n, k in [
            ("RailRadar", "railradar_errors"),
            ("Gemini", "assistant_errors"),
            ("Offline sync", "offline_sync_failures"),
            ("Database", "database_errors"),
        ]
    ],
)
y += 8
chart(
    "Provider outcomes · counts per running instance",
    0,
    24,
    [("{{provider}} · {{outcome}} · {{instance}}", "mumbway_provider_results_total")],
    description="Restarts reset these counters. A failed call may also produce a fallback. Cached responses do not test the provider.",
)
dashboard = dict(
    title="Mumbway | Railway operations",
    uid="mumbway-operations-v2",
    schemaVersion=39,
    version=1,
    timezone="Asia/Kolkata",
    time={"from": "now-1h", "to": "now"},
    refresh="15s",
    tags=["Mumbway", "operations"],
    editable=True,
    panels=panels,
    templating={"list": []},
    __inputs=[
        dict(
            name="DS_MUMBWAY",
            label="Mumbway metrics",
            type="datasource",
            pluginId="prometheus",
            pluginName="Prometheus",
        )
    ],
)
print(json.dumps(dashboard, indent=2, ensure_ascii=False))
