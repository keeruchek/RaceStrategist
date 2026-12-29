"""F1 Race Strategist API.

Simulation-first: a lap-by-lap simulator + seeded Monte Carlo ranking
over illustrative demo calibration.  No trained ML model is connected;
responses say so explicitly.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.core.config import settings
from app.simulation.parameters import CALIBRATION_LABEL, CIRCUITS

app = FastAPI(
    title="F1 Race Strategist API",
    version="0.2.0",
    description=(
        "Digital race strategist: legal strategy generation, lap-by-lap "
        "simulation (fuel, degradation/cliff, weather, traffic, pit loss, "
        "safety car) and seeded Monte Carlo ranking. " + CALIBRATION_LABEL
    ),
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)
app.include_router(router, prefix="/api/v1")


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "stage": "simulation-first",
        "circuits": len(CIRCUITS),
        "calibration": CALIBRATION_LABEL,
    }


@app.get("/")
def root() -> dict:
    return {
        "service": "F1 Race Strategist API",
        "docs": "/docs",
        "endpoints": ["GET /health", "GET /api/v1/circuits",
                      "POST /api/v1/strategy"],
    }
