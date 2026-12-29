from fastapi import APIRouter, HTTPException

from app.optimization.optimizer import StrategyInput, recommend_strategy
from app.schemas.strategy import CircuitInfo, StrategyRequest, StrategyResponse
from app.simulation.parameters import CIRCUITS, circuit_to_dict

router = APIRouter()


@router.get("/circuits", response_model=list[CircuitInfo])
def circuits() -> list[dict]:
    """Circuits the simulator knows, with their illustrative parameters."""
    return [circuit_to_dict(c) for c in CIRCUITS.values()]


@router.post("/strategy", response_model=StrategyResponse)
def strategy(request: StrategyRequest) -> dict:
    try:
        return recommend_strategy(StrategyInput(
            circuit=request.circuit,
            race_laps=request.race_laps,
            rain_scenario=request.rain_scenario,
            starting_position=request.starting_position,
            traffic_level=request.traffic_level,
            track_temp_c=request.track_temp_c,
            risk_aversion=request.risk_aversion,
            safety_car_probability=request.safety_car_probability,
            simulations=request.simulations,
            seed=request.seed,
            pit_loss_override_s=request.pit_loss_override_s,
            max_stops=request.max_stops,
        ))
    except KeyError as exc:            # unknown circuit
        raise HTTPException(status_code=404, detail=str(exc).strip("'\"")) from exc
    except ValueError as exc:          # impossible request (e.g. too few laps)
        raise HTTPException(status_code=422, detail=str(exc)) from exc
