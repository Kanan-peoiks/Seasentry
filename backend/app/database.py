from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.config import settings

# Render (and some other hosts) hand out "postgres://" URLs, but SQLAlchemy 2.x
# requires the "postgresql://" scheme — normalize it so either form works.
database_url = settings.database_url
if database_url.startswith("postgres://"):
    database_url = database_url.replace("postgres://", "postgresql://", 1)

connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}

engine = create_engine(database_url, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def add_missing_columns() -> None:
    """create_all() makes missing tables but never alters existing ones, and
    this project has no migration tool. Columns added to a model after a
    database was created are added here (nullable, so no backfill needed)."""
    from sqlalchemy import inspect, text

    additions = {"incidents": {"geometry": "JSON"}}
    inspector = inspect(engine)
    with engine.begin() as conn:
        for table, columns in additions.items():
            if not inspector.has_table(table):
                continue
            present = {c["name"] for c in inspector.get_columns(table)}
            for name, sql_type in columns.items():
                if name not in present:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {sql_type}"))
