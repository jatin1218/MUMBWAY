"""Server-only storage. Passenger access is mediated by the API."""

from alembic import op
import sqlalchemy as sa

revision = "mw001"
down_revision = None


def upgrade():
    op.create_table(
        "mw_records",
        sa.Column("kind", sa.String(48), primary_key=True),
        sa.Column("id", sa.String(180), primary_key=True),
        sa.Column("owner", sa.String(128), nullable=False),
        sa.Column("body", sa.JSON, nullable=False),
        sa.Column("changed", sa.BigInteger, nullable=False),
    )
    op.create_index("mw_owner", "mw_records", ["owner", "kind", "changed"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE mw_records ENABLE ROW LEVEL SECURITY")
        op.execute("REVOKE ALL ON mw_records FROM PUBLIC")
        op.execute("""DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON mw_records FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON mw_records FROM authenticated; END IF;
  END $$""")


def downgrade():
    op.drop_table("mw_records")
