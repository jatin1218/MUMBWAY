import os, tempfile, unittest, hmac, json, jwt
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

tmp = tempfile.TemporaryDirectory()
os.environ.update(
    APP_ENV="development",
    STATE_DIR=tmp.name,
    DEMO_MODE="true",
    SUPABASE_URL="",
    DATABASE_URL=os.getenv("TEST_DATABASE_URL", ""),
    EMBED_WORKER="false",
    OPERATOR_KEY="test",
    MOCK_PAYMENT_WEBHOOK_SECRET="test",
    RAILRADAR_API_KEY="",
    GEMINI_API_KEY="",
    DATASET_PATH="MUMBWAY_FINAL_DATASETS",
    OTEL_EXPORTER_OTLP_ENDPOINT="",
)
from fastapi.testclient import TestClient
from backend.main import app
from backend.money import tick
from backend.store import engine, now, uid
from backend import rail


def call(path, body=None, headers=None, status=200):
    r = client.request(
        "GET" if body is None else "POST", "/api/v1/" + path, json=body, headers=headers
    )
    assert r.status_code == status, (r.status_code, r.text[:300], path)
    return r.json()


def guest():
    return {"Authorization": "Bearer " + call("auth/guest", {})["token"]}


def setUpModule():
    global client
    client = TestClient(app).__enter__()


def tearDownModule():
    client.__exit__(None, None, None)
    engine.dispose()
    tmp.cleanup()


class Demo(unittest.TestCase):
    def setUp(self):
        self.u = guest()
        self.f = {"source": "VR", "destination": "NSP"}

    def order(self, s, ret=False):
        u = self.u
        q = call(
            "fares/quote",
            dict(self.f, journey_type="RETURN" if ret else "SINGLE"),
            u,
            201,
        )
        assert q["amount_paise"] == (1000 if ret else 500)
        h = dict(u, **{"Idempotency-Key": uid()})

        def book(_):
            return call("bookings", {"quote_id": q["quote_id"]}, h, 201)["booking_id"]

        with ThreadPoolExecutor(3) as pool:
            ids = list(pool.map(book, range(3)))
        assert len(set(ids)) == 1
        self.b = ids[0]
        o = call("payments/orders", {"booking_id": self.b}, h, 201)
        self.ref = o["order_ref"]
        assert call("payments/orders", {"booking_id": self.b}, h, 201) == o
        scenario = "demo/orders/" + self.ref + "/scenario"
        call(scenario, {"scenario": s}, u, 403)
        call(scenario, {"scenario": s}, {"X-Operator-Key": "test"})
        call("payments/orders/" + self.ref + "/confirm", {}, u, 202)

    def state(self):
        return call("bookings/" + self.b + "/status", headers=self.u)

    def test_success(self):
        self.order("success", True)
        raw = json.dumps(
            dict(
                event_id=uid(),
                order_ref=self.ref,
                currency="INR",
                amount_paise=1000,
                status="CAPTURED",
            )
        ).encode()

        def send(sig):
            return client.post(
                "/api/v1/payments/webhooks/mock",
                content=raw,
                headers={"X-Signature": sig},
            )

        assert send("bad").status_code == 403
        with ThreadPoolExecutor(4) as pool:
            assert (
                sum(
                    r.json().get("duplicate", False)
                    for r in pool.map(
                        send, [hmac.new(b"test", raw, "sha256").hexdigest()] * 4
                    )
                )
                == 3
            )
        tick()
        tick()
        assert self.state()["state"] == "COMPLETED"
        tickets = call("tickets", headers=self.u)
        assert len(tickets) == 1
        key = jwt.PyJWK(call("tickets/keys")["keys"][0]).key
        d = jwt.decode(
            tickets[0]["signed"], key, algorithms=["ES256"], issuer="mumbway-demo"
        )
        assert d["exp"] - d["iat"] == 86400
        for path in [
            "tickets/" + self.b,
            "payments/" + self.ref,
            "receipts/" + self.ref,
        ]:
            call(path, headers=guest(), status=404)

    def test_aggregates(self):
        from backend.monitoring import snapshot

        before = snapshot()
        self.order("issue_failure")
        tick()
        assert snapshot()["retrying"] == before["retrying"] + 1
        with patch("backend.money.now", return_value=now() + 15):
            tick()
        after = snapshot()
        for label in ["bookings", "captured", "tickets", "recovered"]:
            assert after[label] == before[label] + 1
        assert after["bookings"] < 5000
        self.order("failure")
        assert snapshot()["failed"] == after["failed"] + 1

    def test_retry(self):
        self.order("issue_failure")
        tick()
        assert self.state()["state"] == "ISSUANCE_PENDING"
        engine.dispose()
        with patch("backend.money.now", return_value=now() + 10):
            tick()
        assert self.state()["state"] == "COMPLETED"

    def test_delayed(self):
        self.order("delayed")
        tick()
        assert not call("tickets", headers=self.u)
        with patch("backend.money.now", return_value=now() + 10):
            tick()
        assert self.state()["state"] == "COMPLETED"

    def test_lost(self):
        self.order("lost_callback")
        with patch("backend.money.now", return_value=now() + 8):
            tick()
        assert self.state()["state"] == "COMPLETED"

    def test_failure(self):
        self.order("failure")
        tick()
        assert self.state()["state"] == "PAYMENT_FAILED"
        assert not call("tickets", headers=self.u)

    def test_input(self):
        call("fares/quote", dict(self.f, amount_paise=1), self.u, 422)
        q = call("fares/quote", self.f, self.u, 201)
        with patch("backend.money.now", return_value=now() + 301):
            call(
                "bookings",
                dict(quote_id=q["quote_id"]),
                dict(self.u, **{"Idempotency-Key": uid()}),
                409,
            )
        assert call("stations/EPR")["code"] == "PBHD"
        assert call("trains/90976/live", headers=self.u)["freshness"] in [
            "sample",
            "unavailable",
        ]
        assert call("assistant/query", dict(self.f, question="time?"), self.u)[
            "source"
        ].startswith("Local")

    def test_connected(self):
        for c in rail.stations:
            if c != "CCG":
                assert rail.plan("CCG", c)["stops"][-1] == c


class LoginVerification(unittest.TestCase):
    def setUp(self):
        from backend import security
        import httpx

        self.auth = security
        self.token = jwt.encode({"sub": "untrusted"}, b"a" * 32, algorithm="HS256")
        self.remote = self.enterContext(patch.object(httpx, "get"))
        self.jwks = self.enterContext(patch.object(security, "jwks"))
        self.enterContext(
            patch.object(security, "issuer", "https://example.supabase.co/auth/v1")
        )
        self.enterContext(patch.dict(os.environ, SUPABASE_PUBLISHABLE_KEY="test"))

    def test_remote(self):
        u = "221aa059-4213-4926-81a0-b8c690c15ef2"
        self.remote.return_value.json.return_value = {"aud": "authenticated", "id": u}
        assert self.auth.passenger("Bearer " + self.token) == u

    def test_rejected(self):
        self.remote.return_value.status_code = 401
        with self.assertRaises(self.auth.HTTPException) as caught:
            self.auth.passenger("Bearer " + self.token)
        assert caught.exception.status_code == 401

    def test_offline(self):
        import httpx

        self.remote.side_effect = httpx.ConnectError("offline")
        with self.assertRaises(self.auth.HTTPException) as caught:
            self.auth.passenger("Bearer " + self.token)
        assert caught.exception.status_code == 503

    def test_asymmetric(self):
        self.jwks.get_signing_key_from_jwt.return_value.key = self.auth.key.public_key()

        def login(exp):
            return self.auth.passenger(
                "Bearer "
                + jwt.encode(
                    dict(
                        iss=self.auth.issuer, aud="authenticated", sub="test", exp=exp
                    ),
                    self.auth.key,
                    algorithm="ES256",
                )
            )

        assert login(now() + 120) == "test"
        with self.assertRaises(self.auth.HTTPException) as caught:
            login(now() - 60)
        assert "expired" in caught.exception.detail
        self.remote.assert_not_called()


class Release(unittest.TestCase):
    def test_release(self):
        data = client.get("/health/ready").json()
        assert data["source"] == "MUMBWAY_FINAL_DATASETS"
        assert [
            data[k]
            for k in [
                "stations",
                "lines",
                "segments",
                "timetable_rows",
                "trains",
                "track_features",
            ]
        ] == [132, 11, 205, 216, 11, 7516]
        assert data["fixtures"] == dict(bookings=5000, payments=5000, disruptions=500)
        assert len(call("tracks?lines_only=true")["features"]) == 3798
        assert len(call("disruptions")["items"]) == 258
        assert call("bookings", headers=guest()) == []

    def test_rules(self):
        q = call(
            "fares/quote",
            dict(
                source="ADH",
                destination="CCG",
                travel_class="FIRST_CLASS",
                journey_type="RETURN",
                passenger_count=2,
            ),
            guest(),
            201,
        )
        assert (
            q["distance_km"] == 21.9
            and q["valid_minutes"] == 1440
            and q["amount_paise"] == 42000
        )
        assert rail.plan("DDR", "DR")["duration"] == 8
        assert rail.plan("VR", "NSP")["distance_km"] == 4.2

    def test_timetable(self):
        u = guest()
        rows = call("trains/93005/live", headers=u)
        assert rows["freshness"] == "sample" and len(rows["report"]) == 37
        assert sum(s["halt"] for s in rows["report"]) == 20
        for n in ["90730", "90780"]:
            assert (
                call("trains/" + n + "/live", headers=u)["source"]
                == "Mumbai Data Atlas"
            )


class UPI(unittest.TestCase):
    def setUp(self):
        self.u = guest()
        q = call("fares/quote", dict(source="VR", destination="NSP"), self.u, 201)
        h = {**self.u, "Idempotency-Key": uid()}
        self.b = call("bookings", dict(quote_id=q["quote_id"]), h, 201)["booking_id"]
        self.p = call("payments/orders", dict(booking_id=self.b, method="UPI"), h, 201)
        self.url = "payments/orders/" + self.p["order_ref"] + "/confirm"
        self.yes = dict(action="approve", app="PhonePe")

    def test_explicit(self):
        call(self.url, {}, self.u, 422)
        call(self.url, self.yes, guest(), 404)
        tick()
        assert call("payments/verify", dict(order_ref=self.p["order_ref"]), self.u)[
            "awaiting_approval"
        ]
        assert not call("tickets", headers=self.u)
        for _ in range(2):
            assert call(self.url, self.yes, self.u, 202)["status"] == "CAPTURED"
            tick()
        assert len(call("tickets", headers=self.u)) == 1

    def test_expiry(self):
        with patch("backend.money.now", return_value=self.p["expires_at"]):
            assert call(self.url, self.yes, self.u, 202)["status"] == "EXPIRED"
            tick()
        assert not call("tickets", headers=self.u)

    def test_abandoned(self):
        with patch("backend.money.now", return_value=self.p["expires_at"] + 10):
            tick()
        assert (
            call("payments/" + self.p["order_ref"], headers=self.u)["status"]
            == "EXPIRED"
        )

    def test_cancelled(self):
        self.stop("cancel", "CANCELLED")

    def test_declined(self):
        self.stop("decline", "FAILED")

    def stop(self, action, state):
        assert call(self.url, dict(action=action), self.u, 202)["status"] == state
        assert call(self.url, self.yes, self.u, 202)["status"] == state
        tick()
        assert not call("tickets", headers=self.u)


class ViaRouting(unittest.TestCase):
    def setUp(self):
        self.u = guest()

    def test_via_plan_and_alternatives(self):
        direct = call("routes/plan?source=ADH&destination=CSMT", headers=self.u)
        via_kyn = call(
            "routes/plan?source=ADH&destination=CSMT&via=KYN", headers=self.u
        )
        assert via_kyn["via"] == "KYN"
        assert "KYN" in via_kyn["stops"]
        assert via_kyn["distance_km"] > direct["distance_km"]
        assert via_kyn["duration"] > direct["duration"]

        alts = call(
            "routes/alternatives?source=ADH&destination=CSMT", headers=self.u
        )
        assert 1 <= len(alts) <= 3
        assert alts[0]["stops"][0] == "ADH" and alts[0]["stops"][-1] == "CSMT"

        # Invalid via matching source/destination rejected
        call("routes/plan?source=ADH&destination=CCG&via=ADH", headers=self.u, status=422)
        call("routes/plan?source=ADH&destination=CCG&via=CCG", headers=self.u, status=422)

    def test_via_quote_and_signed_ticket(self):
        q_direct = call(
            "fares/quote",
            dict(source="ADH", destination="CSMT"),
            self.u,
            201,
        )
        q_via = call(
            "fares/quote",
            dict(
                source="ADH",
                destination="CSMT",
                via="KYN",
                preference="shortest",
                travel_class="FIRST_CLASS",
                journey_type="SINGLE",
                passenger_count=2,
            ),
            self.u,
            201,
        )
        assert q_via["via"] == "KYN"
        assert q_via["via_name"] == "Kalyan Junction"
        assert q_via["distance_km"] > q_direct["distance_km"]

        # Verify server-side fare uses actual Via graph distance slab
        expected_base = next(
            row[2] for row in rail.slabs if q_via["distance_km"] <= row[0]
        )
        assert q_via["amount_paise"] == expected_base * 100 * 2

        h = {**self.u, "Idempotency-Key": uid()}
        b = call("bookings", {"quote_id": q_via["quote_id"]}, h, 201)["booking_id"]
        o = call("payments/orders", {"booking_id": b, "method": "Card"}, h, 201)
        call("payments/orders/" + o["order_ref"] + "/confirm", {}, self.u, 202)
        tick()

        tickets = call("tickets", headers=self.u)
        assert len(tickets) == 1
        key = jwt.PyJWK(call("tickets/keys")["keys"][0]).key
        claims = jwt.decode(
            tickets[0]["signed"], key, algorithms=["ES256"], issuer="mumbway-demo"
        )
        assert claims["via"] == "KYN"
        assert claims["via_name"] == "Kalyan Junction"
        assert claims["distance_km"] == q_via["distance_km"]
        assert claims["demo_only"] is True
        assert "route_label" in claims

        # Assistant supports via parameter
        ans = call(
            "assistant/query",
            dict(source="ADH", destination="CSMT", via="KYN", question="stops?"),
            self.u,
        )
        assert "Kalyan" in ans["answer"]

        # Train search supports station/number query across sample & archive
        found = call("trains?q=93005", headers=self.u)
        assert any(row["number"] == "93005" and row["source"] == "sample" for row in found)
        arch = call("trains?q=90730", headers=self.u)
        assert any(row["number"] == "90730" and row["source"] == "archive" for row in arch)

    def test_legacy_ticket_without_via(self):
        q = call("fares/quote", dict(source="VR", destination="NSP"), self.u, 201)
        h = {**self.u, "Idempotency-Key": uid()}
        b = call("bookings", {"quote_id": q["quote_id"]}, h, 201)["booking_id"]
        o = call("payments/orders", {"booking_id": b, "method": "Card"}, h, 201)
        call("payments/orders/" + o["order_ref"] + "/confirm", {}, self.u, 202)
        tick()
        tickets = call("tickets", headers=self.u)
        key = jwt.PyJWK(call("tickets/keys")["keys"][0]).key
        claims = jwt.decode(
            tickets[0]["signed"], key, algorithms=["ES256"], issuer="mumbway-demo"
        )
        assert "via" not in claims
        assert claims["demo_only"] is True
class Essentials(unittest.TestCase):
    def test_products(self):
        for product,amount,duration in [('Monthly',10000,43200),('Quarterly',27500,129600),('Platform',1000,120)]:
            u=guest()
            h=dict(u,**{'Idempotency-Key':uid()})
            q=call('fares/quote',dict(source='VR',destination='NSP',product=product),u,201)
            assert q['amount_paise']==amount and q['valid_minutes']==duration
            b=call('bookings',dict(quote_id=q['quote_id']),h,201)['booking_id']
            ref=call('payments/orders',dict(booking_id=b,method='Card'),h,201)['order_ref']
            path='bookings/'+b+'/refund'
            call(path,{},u,409)
            call('payments/orders/'+ref+'/confirm',{},u,202)
            tick()
            t=call('tickets/'+b,headers=u)
            body=jwt.decode(t['signed'],options={'verify_signature':False})
            assert body['product']==product and body['exp']-body['iat']==60*duration
            call(path,{},guest(),404)
            result=call(path,{},u)
            assert result['amount_paise']==amount and result==call(path,{},u)
            assert call('tickets/'+b,headers=u)['state']=='REFUNDED'
            assert call('payments/verify',dict(order_ref=ref),u)['status']=='REFUNDED'
    def test_location(self):
        u=guest()
        f=dict(source='ADH',destination='CCG',travel_class='AC_LOCAL')
        with patch.dict(os.environ,GPS_RADIUS_M='500'):
            call('fares/quote',f,u,422)
            call('fares/quote',dict(f,latitude=0,longitude=0,accuracy=10),u,422)
            s=rail.stations['ADH']
            q=call('fares/quote',dict(f,latitude=s['latitude'],longitude=s['longitude'],accuracy=20),u,201)
            assert q['amount_paise']==7000 and 'latitude' not in q

class Commute(unittest.TestCase):
    def test_route_updates(self):
        u=guest()
        path='commute/route?source=ADH&destination=CCG'
        for level in ['Light','Busy']:
            call('commute/crowd',dict(source='ADH',destination='CCG',level=level),u)
        result=call(path,headers=u)
        assert result['reports']==1 and result['level']=='Busy'
        item=dict(kind='Mega block',station='ADH',starts=now()-10,ends=now()+3600,message='Demo work')
        call('commute/notice',item,u,403)
        call('commute/notice',item,{'X-Operator-Key':'test'})
        assert call(path,headers=u)['notices'][0]['message']=='Demo work'
        assert not call('commute/route?source=VR&destination=NSP',headers=u)['notices']
    def test_reports(self):
        from backend.store import tx,put
        u=guest()
        path='commute/train?number=90976&station=ADH'
        body=dict(source='RailRadar',freshness='reported',report=dict(status='running',stations=[dict(stationCode="ADH",platform=3)]))
        with patch("backend.providers.live",return_value=body):
            assert call(path,headers=u)['platform']=='3'
            with tx() as db:
                put(db,'platform-history','90976-ADH','service',{'2025-01-01':'2','2025-01-02':'2','2025-01-03':'1'})
            body['report']['stations']=[]
            assert call(path,headers=u)['prediction']=='2'
            body['report']['status']='cancelled'
            assert call(path,headers=u)['cancelled']
            body['freshness']='stale'
            assert not call(path,headers=u)['cancelled']
