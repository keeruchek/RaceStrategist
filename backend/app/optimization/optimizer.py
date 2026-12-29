"""Strategy candidate generation + seeded Monte Carlo ranking.

Pure standard library; no FastAPI/Pydantic imports, so the core is unit
testable anywhere.  The API layer adapts HTTP schemas to/from these dicts.

Method (simulation-first, honestly labelled — no trained ML model):
1. Generate *legal* candidate strategies (1-3 stops; a dry race must use
   at least two dry compounds; wet/mixed races use wet compounds).
2. Screen every candidate with the deterministic lap-by-lap simulator.
3. Re-rank the best, most diverse candidates with seeded Monte Carlo over
   degradation, pace, pit-stop, traffic, weather and safety-car scenarios,
   using common random numbers so candidates face identical conditions.
4. Rank by risk-adjusted time = mean + risk_aversion * std-dev.
"""
from __future__ import annotations

import math
import random
import statistics
from dataclasses import dataclass
from itertools import combinations

from app.simulation.parameters import (
    CALIBRATION_LABEL, COMPOUNDS, Circuit, get_circuit,
)
from app.simulation.race_simulator import (
    RaceContext, Scenario, StrategyPlan, clean_air_lap_s, simulate_strategy,
)

# Sensible compound sequences per weather regime.  Adjacent stints always
# differ except in a fully wet race, where fresh inters/wets are legal.
DRY_SEQUENCES: tuple[tuple[str, ...], ...] = (
    ("soft", "medium"), ("medium", "hard"), ("soft", "hard"),
    ("medium", "soft"), ("hard", "medium"), ("hard", "soft"),
    ("soft", "medium", "soft"), ("soft", "hard", "medium"),
    ("medium", "soft", "medium"), ("medium", "hard", "soft"),
    ("medium", "soft", "hard"), ("hard", "medium", "soft"),
    ("soft", "medium", "hard"), ("medium", "hard", "medium"),
    ("soft", "medium", "soft", "medium"), ("medium", "soft", "medium", "soft"),
    ("soft", "hard", "soft", "medium"), ("medium", "hard", "soft", "medium"),
)
WET_SEQUENCES: tuple[tuple[str, ...], ...] = (
    ("intermediate", "intermediate"), ("wet", "intermediate"),
    ("intermediate", "wet"), ("wet", "wet"),
    ("intermediate", "intermediate", "intermediate"),
    ("wet", "intermediate", "intermediate"),
    ("intermediate", "wet", "intermediate"),
    ("wet", "wet", "intermediate"),
    ("intermediate", "intermediate", "intermediate", "intermediate"),
    ("wet", "intermediate", "intermediate", "intermediate"),
)
MIXED_SEQUENCES: tuple[tuple[str, ...], ...] = (
    ("medium", "intermediate"), ("soft", "intermediate"),
    ("intermediate", "medium"), ("intermediate", "soft"),
    ("medium", "intermediate", "medium"), ("soft", "intermediate", "soft"),
    ("soft", "intermediate", "medium"), ("medium", "intermediate", "soft"),
    ("hard", "intermediate", "medium"), ("intermediate", "medium", "soft"),
    ("medium", "wet", "intermediate"), ("medium", "intermediate", "intermediate"),
    ("intermediate", "intermediate", "medium"),
    ("soft", "intermediate", "intermediate", "soft"),
    ("medium", "intermediate", "intermediate", "medium"),
)


@dataclass
class StrategyInput:
    circuit: str
    race_laps: int | None = None          # None -> circuit default
    rain_scenario: str = "dry"            # dry | variable | wet
    starting_position: int = 5
    traffic_level: float = 0.5            # 0..1
    track_temp_c: float = 35.0
    risk_aversion: float = 0.35           # 0 = pure pace, 1 = strongly risk-averse
    safety_car_probability: float | None = None  # None -> circuit default
    simulations: int = 240                # Monte Carlo scenarios per finalist
    seed: int = 42
    pit_loss_override_s: float | None = None
    max_stops: int = 3


def is_legal(plan: StrategyPlan, race_laps: int, rain_scenario: str) -> bool:
    """Sporting legality + basic stint sanity for a candidate."""
    if not 1 <= plan.stops <= 3:
        return False
    if plan.stints[0].start_lap != 1 or plan.stints[-1].end_lap != race_laps:
        return False
    compounds = plan.compounds
    if rain_scenario == "dry":
        if any(COMPOUNDS[c].is_wet_compound for c in compounds):
            return False
        if len(set(compounds)) < 2:      # two-compound rule
            return False
    elif rain_scenario == "wet":
        if not all(COMPOUNDS[c].is_wet_compound for c in compounds):
            return False
    else:  # variable / mixed: must plan for the crossover both ways
        if not any(COMPOUNDS[c].is_wet_compound for c in compounds):
            return False
        if not any(not COMPOUNDS[c].is_wet_compound for c in compounds):
            return False
    return all(s.laps >= 3 for s in plan.stints)


def _stint_bounds(compound_id: str, race_laps: int, circuit: Circuit) -> tuple[int, int]:
    compound = COMPOUNDS[compound_id]
    min_laps = max(4, round(race_laps * 0.10))
    # Abrasive circuits shorten sensible stints; wet tyres in the wet last.
    frac = compound.max_stint_frac
    if not compound.is_wet_compound:
        frac /= max(0.7, circuit.degradation_multiplier)
    max_laps = max(min_laps + 2, round(race_laps * min(frac, 0.85)))
    return min_laps, min(max_laps, race_laps - 3)


def generate_candidates(ctx: RaceContext, max_stops: int = 3) -> list[StrategyPlan]:
    """All legal candidates on a pit-lap grid (finer for fewer stops)."""
    race_laps, circuit = ctx.race_laps, ctx.circuit
    sequences = {"dry": DRY_SEQUENCES, "wet": WET_SEQUENCES}.get(
        ctx.rain_scenario, MIXED_SEQUENCES)
    candidates: list[StrategyPlan] = []
    for seq in sequences:
        stops = len(seq) - 1
        if stops > max_stops:
            continue
        bounds = [_stint_bounds(c, race_laps, circuit) for c in seq]
        if sum(b[0] for b in bounds) > race_laps:
            continue
        step = 2 if stops == 1 else 3 if stops == 2 else 4
        if race_laps <= 30:
            step = 1 if stops == 1 else 2
        pit_options = list(range(bounds[0][0], race_laps - 2, step))
        for pit_laps in combinations(pit_options, stops):
            plan = StrategyPlan.from_pit_laps(seq, pit_laps, race_laps)
            if all(bounds[i][0] <= s.laps <= bounds[i][1]
                   for i, s in enumerate(plan.stints)) \
                    and is_legal(plan, race_laps, ctx.rain_scenario):
                candidates.append(plan)
    if not candidates:
        raise ValueError(
            f"No legal strategy candidates for {race_laps} laps "
            f"({ctx.rain_scenario}); try a longer race distance.")
    return candidates


def _sample_scenarios(rng: random.Random, count: int, ctx: RaceContext,
                      sc_probability: float, max_stops: int) -> list[Scenario]:
    scenarios = []
    for _ in range(count):
        sc_laps: frozenset[int] = frozenset()
        if rng.random() < sc_probability and ctx.race_laps > 12:
            start = rng.randint(4, ctx.race_laps - 6)
            duration = rng.randint(3, 6)
            sc_laps = frozenset(range(start, min(start + duration, ctx.race_laps)))
        scenarios.append(Scenario(
            degradation_multiplier=min(1.45, max(0.65, rng.gauss(1.0, 0.14))),
            pace_offset_s=rng.gauss(0.0, 0.12),
            wetness_scale=min(1.5, max(0.4, rng.gauss(1.0, 0.25)))
            if ctx.rain_scenario != "dry" else 1.0,
            traffic_multiplier=min(1.8, max(0.3, rng.gauss(1.0, 0.35))),
            pit_extra_s=tuple(max(0.0, rng.gauss(0.6, 0.9))
                              for _ in range(max_stops)),
            safety_car_laps=sc_laps,
        ))
    return scenarios


@dataclass
class _Scored:
    plan: StrategyPlan
    deterministic_s: float
    mean_s: float = 0.0
    std_s: float = 0.0
    p10_s: float = 0.0
    p90_s: float = 0.0
    risk_adjusted_s: float = 0.0
    win_probability: float = 0.0
    sc_pit_probability: float = 0.0


def _percentile(sorted_values: list[float], q: float) -> float:
    if not sorted_values:
        return 0.0
    idx = min(len(sorted_values) - 1, max(0, round(q * (len(sorted_values) - 1))))
    return sorted_values[idx]


def _pit_windows(plan: StrategyPlan, ctx: RaceContext,
                 base_time: float) -> list[dict]:
    """For each stop, the lap range costing <=1.5s vs. the chosen lap."""
    windows = []
    for i, pit_lap in enumerate(plan.pit_laps):
        deltas: dict[int, float] = {}
        for shifted in range(max(3, pit_lap - 7), min(ctx.race_laps - 2, pit_lap + 8)):
            pits = list(plan.pit_laps)
            pits[i] = shifted
            if any(b - a < 4 for a, b in zip([0, *pits], [*pits, ctx.race_laps])):
                continue
            trial = StrategyPlan.from_pit_laps(plan.compounds, pits, ctx.race_laps)
            deltas[shifted] = simulate_strategy(
                trial, ctx, keep_trace=False).total_time_s - base_time
        acceptable = [lap for lap, d in deltas.items() if d <= 1.5]
        best_lap = min(deltas, key=deltas.get) if deltas else pit_lap
        windows.append({
            "stop": i + 1,
            "from_compound": plan.compounds[i],
            "to_compound": plan.compounds[i + 1],
            "planned_lap": pit_lap,
            "optimal_lap": best_lap,
            "window_start_lap": min(acceptable) if acceptable else pit_lap,
            "window_end_lap": max(acceptable) if acceptable else pit_lap,
            "flexibility_laps": (max(acceptable) - min(acceptable) + 1)
            if acceptable else 1,
        })
    return windows


def _undercut_overcut(plan: StrategyPlan, ctx: RaceContext) -> list[dict]:
    """Fresh-tyre gain (undercut power) vs. staying out (overcut) per stop."""
    indicators = []
    base_scenario = Scenario()
    for i, pit_lap in enumerate(plan.pit_laps):
        old = COMPOUNDS[plan.compounds[i]]
        new = COMPOUNDS[plan.compounds[i + 1]]
        old_age = plan.stints[i].laps
        old_lap = clean_air_lap_s(ctx, old, old_age, pit_lap, base_scenario)
        new_lap = clean_air_lap_s(ctx, new, 1, pit_lap + 2, base_scenario) \
            + new.warmup_s * 0.5
        gain = old_lap - new_lap     # seconds/lap the fresh tyre is faster
        rating = "strong" if gain >= 1.2 else "moderate" if gain >= 0.5 else "weak"
        laps_to_recover = ctx.pit_loss_s / gain if gain > 0.05 else None
        indicators.append({
            "stop": i + 1,
            "pit_lap": pit_lap,
            "from_compound": old.id,
            "to_compound": new.id,
            "fresh_tyre_gain_s_per_lap": round(gain, 2),
            "undercut_rating": rating,
            "overcut_viable": bool(gain < 0.5
                                   or ctx.circuit.overtaking_difficulty > 0.75),
            "laps_to_recover_pit_loss": round(laps_to_recover, 1)
            if laps_to_recover else None,
            "note": (
                f"Fresh {new.name.lower()}s gain ~{gain:.1f}s/lap over the worn "
                f"{old.name.lower()}s: undercut is {rating}."
                + (" Track position is king here, so the overcut / staying out "
                   "keeps real value." if ctx.circuit.overtaking_difficulty > 0.75
                   else "")
            ),
        })
    return indicators


def _rationale(best: _Scored, alternatives: list[_Scored], ctx: RaceContext,
               sc_probability: float) -> list[str]:
    plan, circuit = best.plan, ctx.circuit
    names = " → ".join(COMPOUNDS[c].name for c in plan.compounds)
    reasons = [
        f"{plan.stops}-stop ({names}), pitting on lap(s) "
        f"{', '.join(str(p) for p in plan.pit_laps)}: best risk-adjusted "
        f"race time across the Monte Carlo scenarios.",
    ]
    if alternatives:
        margin = alternatives[0].risk_adjusted_s - best.risk_adjusted_s
        reasons.append(
            f"Beats the next distinct plan ({alternatives[0].plan.label}) by "
            f"~{margin:.1f}s risk-adjusted; it wins "
            f"{best.win_probability:.0%} of sampled scenarios outright.")
    if circuit.degradation_multiplier >= 1.2:
        reasons.append(
            f"{circuit.name} is hard on tyres (degradation x"
            f"{circuit.degradation_multiplier:.2f} in this calibration), which "
            "rewards shorter stints and fresher rubber late.")
    elif circuit.degradation_multiplier <= 0.85:
        reasons.append(
            f"Low tyre wear at {circuit.name} makes track position and fewer "
            "stops worth more than fresh rubber.")
    if ctx.pit_loss_s >= 24:
        reasons.append(
            f"Pit loss is expensive here (~{ctx.pit_loss_s:.0f}s), so every "
            "extra stop must earn its keep in pace.")
    if sc_probability >= 0.5:
        reasons.append(
            f"Safety-car chance is high (~{sc_probability:.0%}); a stop under "
            f"neutralisation costs roughly half the green-flag pit loss, and "
            f"this plan gets that discount in {best.sc_pit_probability:.0%} "
            "of scenarios.")
    if ctx.rain_scenario == "variable":
        reasons.append(
            "Mixed conditions: the plan crosses to intermediates for the "
            "shower and back to slicks as the track dries; timing that "
            "crossover is where most of the variance lives.")
    elif ctx.rain_scenario == "wet":
        reasons.append(
            "Full-wet race: intermediates are the faster tyre once standing "
            "water clears; full wets only pay in the heaviest phase.")
    if circuit.overtaking_difficulty >= 0.8:
        reasons.append(
            "Overtaking is very difficult here, so the model penalises "
            "rejoining in traffic after each stop.")
    reasons.append(
        f"Uncertainty: ±{best.std_s:.1f}s (1σ) across scenarios; "
        f"10-90th percentile spread {best.p90_s - best.p10_s:.1f}s.")
    return reasons


def _plan_dict(scored: _Scored, ctx: RaceContext, rank: int,
               best_risk_adjusted: float) -> dict:
    plan = scored.plan
    return {
        "rank": rank,
        "label": plan.label,
        "stops": plan.stops,
        "pit_laps": list(plan.pit_laps),
        "stints": [
            {"compound": s.compound, "compound_short": COMPOUNDS[s.compound].short,
             "start_lap": s.start_lap, "end_lap": s.end_lap, "laps": s.laps}
            for s in plan.stints
        ],
        "estimated_race_time_seconds": round(scored.mean_s, 2),
        "deterministic_time_seconds": round(scored.deterministic_s, 2),
        "uncertainty_seconds": round(scored.std_s, 2),
        "p10_seconds": round(scored.p10_s, 2),
        "p90_seconds": round(scored.p90_s, 2),
        "risk_adjusted_seconds": round(scored.risk_adjusted_s, 2),
        "delta_to_best_seconds": round(scored.risk_adjusted_s - best_risk_adjusted, 2),
        "win_probability": round(scored.win_probability, 3),
        "pit_under_safety_car_probability": round(scored.sc_pit_probability, 3),
    }


def recommend_strategy(inp: StrategyInput) -> dict:
    """Full pipeline: candidates -> screen -> Monte Carlo -> ranked answer."""
    circuit = get_circuit(inp.circuit)          # KeyError if unknown
    race_laps = inp.race_laps or circuit.default_laps
    if race_laps < 12:
        raise ValueError("race_laps must be at least 12 for a meaningful strategy.")
    if inp.rain_scenario not in ("dry", "variable", "wet"):
        raise ValueError(f"rain_scenario must be dry|variable|wet, got {inp.rain_scenario!r}")
    ctx = RaceContext(
        circuit=circuit, race_laps=race_laps, rain_scenario=inp.rain_scenario,
        starting_position=max(1, min(20, inp.starting_position)),
        traffic_level=max(0.0, min(1.0, inp.traffic_level)),
        track_temp_c=inp.track_temp_c,
        pit_loss_override_s=inp.pit_loss_override_s,
    )
    sc_probability = circuit.safety_car_probability \
        if inp.safety_car_probability is None \
        else max(0.0, min(1.0, inp.safety_car_probability))
    risk_aversion = max(0.0, min(1.0, inp.risk_aversion))
    simulations = max(20, min(2000, inp.simulations))

    candidates = generate_candidates(ctx, max_stops=max(1, min(3, inp.max_stops)))
    screened = sorted(
        (_Scored(p, simulate_strategy(p, ctx, keep_trace=False).total_time_s)
         for p in candidates),
        key=lambda s: s.deterministic_s,
    )
    # Finalists: best overall, but cap repeats of one compound sequence so
    # the Monte Carlo stage compares genuinely different plans.
    finalists: list[_Scored] = []
    per_sequence: dict[tuple, int] = {}
    for scored in screened:
        seq = scored.plan.compounds
        if per_sequence.get(seq, 0) >= 3:
            continue
        per_sequence[seq] = per_sequence.get(seq, 0) + 1
        finalists.append(scored)
        if len(finalists) >= 24:
            break

    rng = random.Random(inp.seed)
    scenarios = _sample_scenarios(rng, simulations, ctx, sc_probability, 3)
    totals: list[list[float]] = []      # totals[finalist][scenario]
    for scored in finalists:
        times, sc_pits = [], 0
        for scenario in scenarios:      # common random numbers across plans
            result = simulate_strategy(scored.plan, ctx, scenario, keep_trace=False)
            times.append(result.adjusted_total_s)
            sc_pits += result.pitted_under_safety_car
        ordered = sorted(times)
        scored.mean_s = statistics.fmean(times)
        scored.std_s = statistics.pstdev(times)
        scored.p10_s = _percentile(ordered, 0.10)
        scored.p90_s = _percentile(ordered, 0.90)
        scored.risk_adjusted_s = scored.mean_s + risk_aversion * scored.std_s
        scored.sc_pit_probability = sc_pits / len(scenarios)
        totals.append(times)
    for j in range(len(scenarios)):
        winner = min(range(len(finalists)), key=lambda i: totals[i][j])
        finalists[winner].win_probability += 1.0 / len(scenarios)

    ranked = sorted(finalists, key=lambda s: s.risk_adjusted_s)
    best = ranked[0]
    # Alternatives: next plans with a different compound sequence.
    alternatives, seen = [], {best.plan.compounds}
    for scored in ranked[1:]:
        if scored.plan.compounds in seen:
            continue
        seen.add(scored.plan.compounds)
        alternatives.append(scored)
        if len(alternatives) >= 3:
            break

    trace = simulate_strategy(best.plan, ctx)
    best_dict = _plan_dict(best, ctx, 1, best.risk_adjusted_s)
    return {
        "status": "ok",
        "message": (
            "Simulation-first recommendation from illustrative demo "
            "calibration; not a trained ML model and not a prediction."),
        "calibration": CALIBRATION_LABEL,
        "circuit": {
            "id": circuit.id, "name": circuit.name, "country": circuit.country,
            "race_laps": race_laps, "pit_loss_seconds": ctx.pit_loss_s,
            "degradation_multiplier": circuit.degradation_multiplier,
            "safety_car_probability": sc_probability,
            "overtaking_difficulty": circuit.overtaking_difficulty,
        },
        "inputs": {
            "rain_scenario": inp.rain_scenario,
            "starting_position": ctx.starting_position,
            "traffic_level": ctx.traffic_level,
            "track_temp_c": ctx.track_temp_c,
            "risk_aversion": risk_aversion,
            "seed": inp.seed,
        },
        "candidates_evaluated": len(candidates),
        "finalists_monte_carlo": len(finalists),
        "simulations_per_finalist": simulations,
        "recommended": best_dict,
        "alternatives": [
            _plan_dict(a, ctx, i + 2, best.risk_adjusted_s)
            for i, a in enumerate(alternatives)
        ],
        "pit_windows": _pit_windows(best.plan, ctx, best.deterministic_s),
        "undercut_overcut": _undercut_overcut(best.plan, ctx),
        "rationale": _rationale(best, alternatives, ctx, sc_probability),
        "lap_times_seconds": trace.lap_times_s,
        # Backwards-compatible top-level fields (original scaffold shape):
        "stints": best_dict["stints"],
        "estimated_race_time_seconds": best_dict["estimated_race_time_seconds"],
        "uncertainty_seconds": best_dict["uncertainty_seconds"],
        "assumptions": [
            CALIBRATION_LABEL,
            "Single-car optimisation against a traffic model, not a full-grid "
            "game-theoretic simulation.",
            "Safety car, weather and degradation are sampled scenarios, "
            "seeded for reproducibility. Monte Carlo times are "
            "green-flag-equivalent (safety-car neutralisation time, common "
            "to all strategies, is excluded) so uncertainty reflects "
            "strategy-relevant variance.",
            "Fuel load, tyre wear and pit loss are modelled proxies, not "
            "team telemetry.",
        ],
    }
