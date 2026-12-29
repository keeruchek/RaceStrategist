"""Pydantic schemas for the strategy API.

The request keeps the original scaffold fields (season, circuit,
race_laps, mode, weather_mode, rain_scenario) so existing clients keep
working, and adds optional simulation controls with sane defaults.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class StrategyRequest(BaseModel):
    circuit: str = Field(..., examples=["Silverstone"])
    season: int = 2027
    driver: str | None = None
    # None -> the circuit's default race distance.
    race_laps: int | None = Field(default=None, ge=12, le=120)
    mode: Literal["single_driver", "full_grid"] = "single_driver"
    weather_mode: Literal["historical", "forecast", "custom"] = "custom"
    rain_scenario: Literal["dry", "variable", "wet"] = "dry"
    starting_position: int = Field(default=5, ge=1, le=20)
    traffic_level: float = Field(default=0.5, ge=0.0, le=1.0)
    track_temp_c: float = Field(default=35.0, ge=-5.0, le=65.0)
    risk_aversion: float = Field(default=0.35, ge=0.0, le=1.0)
    safety_car_probability: float | None = Field(default=None, ge=0.0, le=1.0)
    simulations: int = Field(default=240, ge=20, le=2000)
    seed: int = 42
    pit_loss_override_s: float | None = Field(default=None, gt=0, le=90)
    max_stops: int = Field(default=3, ge=1, le=3)


class Stint(BaseModel):
    compound: str
    compound_short: str = ""
    start_lap: int
    end_lap: int
    laps: int = 0


class PlanSummary(BaseModel):
    rank: int
    label: str
    stops: int
    pit_laps: list[int]
    stints: list[Stint]
    estimated_race_time_seconds: float
    deterministic_time_seconds: float
    uncertainty_seconds: float
    p10_seconds: float
    p90_seconds: float
    risk_adjusted_seconds: float
    delta_to_best_seconds: float
    win_probability: float
    pit_under_safety_car_probability: float


class PitWindow(BaseModel):
    stop: int
    from_compound: str
    to_compound: str
    planned_lap: int
    optimal_lap: int
    window_start_lap: int
    window_end_lap: int
    flexibility_laps: int


class UndercutOvercut(BaseModel):
    stop: int
    pit_lap: int
    from_compound: str
    to_compound: str
    fresh_tyre_gain_s_per_lap: float
    undercut_rating: Literal["weak", "moderate", "strong"]
    overcut_viable: bool
    laps_to_recover_pit_loss: float | None
    note: str


class CircuitSummary(BaseModel):
    id: str
    name: str
    country: str
    race_laps: int
    pit_loss_seconds: float
    degradation_multiplier: float
    safety_car_probability: float
    overtaking_difficulty: float


class CircuitInfo(BaseModel):
    id: str
    name: str
    country: str
    default_laps: int
    length_km: float
    base_lap_time_s: float
    pit_loss_s: float
    degradation_multiplier: float
    safety_car_probability: float
    overtaking_difficulty: float
    calibration: str


class StrategyResponse(BaseModel):
    status: str
    message: str
    calibration: str
    circuit: CircuitSummary
    inputs: dict
    candidates_evaluated: int
    finalists_monte_carlo: int
    simulations_per_finalist: int
    recommended: PlanSummary
    alternatives: list[PlanSummary] = []
    pit_windows: list[PitWindow] = []
    undercut_overcut: list[UndercutOvercut] = []
    rationale: list[str] = []
    lap_times_seconds: list[float] = []
    assumptions: list[str] = []
    # Backwards-compatible convenience fields:
    stints: list[Stint] = []
    estimated_race_time_seconds: float | None = None
    uncertainty_seconds: float | None = None
