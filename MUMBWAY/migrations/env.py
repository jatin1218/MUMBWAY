from alembic import context
from backend.store import engine, meta

with engine.connect() as db:
    context.configure(connection=db, target_metadata=meta)
    with context.begin_transaction():
        context.run_migrations()
