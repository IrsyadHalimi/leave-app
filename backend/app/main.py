from contextlib import asynccontextmanager
import logging

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.db.session import Base, SessionLocal, engine
import app.models  # noqa: F401 - register all SQLAlchemy models
from app.services.reminder_service import run_reminder_engine

settings = get_settings()
logger = logging.getLogger(__name__)
scheduler = BackgroundScheduler()


def _scheduled_reminder_job():
    db = SessionLocal()
    try:
        count = run_reminder_engine(db)
        if count:
            logger.info("Scheduled reminder engine created %s notification(s)", count)
    except Exception as exc:
        logger.warning("Reminder scheduler skipped: %s", exc)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_: FastAPI):
    # In production, schema changes MUST be applied via `alembic upgrade head`
    if settings.APP_ENV != "production":
        Base.metadata.create_all(bind=engine)
    scheduler.add_job(
        _scheduled_reminder_job,
        "interval",
        minutes=settings.REMINDER_CRON_INTERVAL_MINUTES,
        id="reminder_engine",
        replace_existing=True,
    )
    scheduler.start()
    yield
    scheduler.shutdown(wait=False)


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix=settings.API_V1_PREFIX)


@app.exception_handler(IntegrityError)
async def integrity_error_handler(_: Request, exc: IntegrityError):
    return JSONResponse(
        status_code=409,
        content={"detail": "Data conflict: duplicate unique value or invalid foreign key reference."},
    )


@app.get("/health", tags=["Health"])
def health_check():
    return {"status": "ok", "app": settings.APP_NAME}
