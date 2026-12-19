"""Exercise the observer's sales query with MySQL functions emulated by SQLite."""

from pathlib import Path
import sqlite3, re

source = (Path(__file__).resolve().parents[1] / "telemetry/risk.py").read_text()
sql = source[source.index("SELECT source_name") :].split('"""')[0]
db = sqlite3.connect(":memory:")
db.create_function("regexp", 2, lambda pattern, value: bool(re.search(pattern, value)))
db.create_function("IF", 3, lambda condition, a, b: a if condition else b)
db.create_function("CONCAT", 2, lambda a, b: a + b)
db.executescript("""
attach ':memory:' as booking_db;
attach ':memory:' as payment_db;
create table booking_db.bookings(id integer,status text,customer_email text);
create table booking_db.idempotency_keys(booking_id integer,idem_key text,response_code integer);
create table payment_db.payments(booking_id integer,status text,amount integer);
insert into booking_db.bookings values (1,'CONFIRMED',''),(2,'CONFIRMED',''),(3,'CONFIRMED',''),(4,'HELD',''),(5,'CONFIRMED','');
insert into payment_db.payments values (1,'CONFIRMED',35),(2,'CONFIRMED',70),(3,'CONFIRMED',35),(4,'CONFIRMED',35),(5,'FAILED',35);
insert into booking_db.idempotency_keys values (1,'button',200),(1,'sim-failure',409),(2,'sim-rush-72af13ed-1',200),(2,'sim-retry',200),(3,'rush-72af13ed-2',200);
""")
assert dict(db.execute(sql)) == {"user": 35, "simulator": 105}
print(
    "PASS corridor user 35 + simulator 105 = 140, legacy, duplicate, failed and unresolved cases"
)
