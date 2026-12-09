from fastapi import APIRouter

from app.api.v1.endpoints import (
    analytics,
    auth,
    leaves,
    masters,
    rbac,
    reports,
    tickets_returns,
    workflows,
)

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(rbac.router)
api_router.include_router(workflows.router)
api_router.include_router(masters.router)
api_router.include_router(leaves.router)
api_router.include_router(tickets_returns.router)
api_router.include_router(analytics.router)
api_router.include_router(reports.router)
