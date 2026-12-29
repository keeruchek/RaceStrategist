"""Lap-by-lap race simulator (pure standard library).

Models, per lap: compound pace, tyre degradation with a wear "cliff",
fuel burn-off, track wetness vs. compound suitability, traffic / dirty
air, pit-lane loss (reduced under a safety car), out-lap warm-up, and
safety-car neutralisation (lap times converge, wear and fuel burn drop).

All parameters are illustrative demo calibration — see parameters.py.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from app.simulation.parameters import COMPOUNDS, Circuit, Compound

START_FUEL_KG = 105.0
SC_LAP_TIME_FACTOR = 1.38     # safety-car laps run ~38% slower than base
SC_PIT_LOSS_FACTOR = 0.45     # pitting under SC costs far less relative time
SC_WEAR_FACTOR = 0.4          # tyres barely wear behind the safety car
SC_FUEL_FACTOR = 0.55


@dataclass(frozen=True)
class StintPlan:
    compound: str
    start_lap: int   # 1-based, inclusive
    end_lap: int     # inclusive

    @property
    def laps(self) -> int:
        return self.end_lap - self.start_lap + 1


@dataclass(frozen=True)
class StrategyPlan:
    stints: tuple[StintPlan, ...]

    @property
    def stops(self) -> int:
        return len(self.stints) - 1

    @property
    def pit_laps(self) -> tuple[int, ...]:
        """Lap at the end of which the car pits (the in-lap)."""
        return tuple(s.end_lap for s in self.stints[:-1])

    @property
    def compounds(self) -> tuple[str, ...]:
        return tuple(s.compound for s in self.stints)

    @property
    def label(self) -> str:
        return "-".join(COMPOUNDS[c].short for c in self.compounds)

    @classmethod
    def from_pit_laps(cls, compounds, pit_laps, race_laps: int) -> "StrategyPlan":
        bounds = [1, *[p + 1 for p in pit_laps], race_laps + 1]
        return cls(tuple(
            StintPlan(compounds[i], bounds[i], bounds[i + 1] - 1)
            for i in range(len(compounds))
        ))


@dataclass(frozen=True)
class RaceContext:
    circuit: Circuit
    race_laps: int
    rain_scenario: str = "dry"        # dry | variable | wet
    starting_position: int = 5
    traffic_level: float = 0.5        # 0 = clean air, 1 = heavy traffic
    track_temp_c: float = 35.0
    pit_loss_override_s: float | None = None

    @property
    def pit_loss_s(self) -> float:
        return self.pit_loss_override_s or self.circuit.pit_loss_s


@dataclass
class Scenario:
    """One sampled set of race conditions for Monte Carlo evaluation."""

    degradation_multiplier: float = 1.0
    pace_offset_s: float = 0.0            # car/driver pace vs. base, per lap
    wetness_scale: float = 1.0
    traffic_multiplier: float = 1.0
    pit_extra_s: tuple[float, ...] = ()   # extra stationary time per stop
    safety_car_laps: frozenset[int] = frozenset()
    lap_noise_s: float = 0.0              # std-dev of per-lap noise (0 = off)


@dataclass
class SimulationResult:
    total_time_s: float
    lap_times_s: list[float] = field(default_factory=list)
    pit_laps: tuple[int, ...] = ()
    pitted_under_safety_car: bool = False
    # Extra time safety-car laps add vs. circulating at base pace.  It is
    # (almost) identical for every strategy, so ranking uses the
    # green-flag-equivalent time below; otherwise Monte Carlo uncertainty
    # would just measure how long the safety car stayed out.
    neutralisation_excess_s: float = 0.0

    @property
    def adjusted_total_s(self) -> float:
        return self.total_time_s - self.neutralisation_excess_s


def wetness_at_lap(lap: int, race_laps: int, rain_scenario: str) -> float:
    """Track wetness 0 (bone dry) .. 1 (standing water), deterministic profile."""
    frac = lap / max(race_laps, 1)
    if rain_scenario == "dry":
        return 0.0
    if rain_scenario == "wet":
        # Wet throughout, easing slightly late as the track rubbers in/drains.
        return max(0.45, 0.78 - 0.25 * frac)
    # variable / mixed: dry start, a shower mid-race, then drying.
    if frac < 0.30:
        return 0.05 * (frac / 0.30)
    if frac < 0.45:                      # rain arrives
        return 0.05 + 0.62 * ((frac - 0.30) / 0.15)
    if frac < 0.65:                      # wettest phase
        return 0.67 - 0.10 * ((frac - 0.45) / 0.20)
    return max(0.03, 0.57 * (1.0 - (frac - 0.65) / 0.35))  # drying out


def degradation_s(compound: Compound, tyre_age: float, circuit: Circuit,
                  multiplier: float = 1.0) -> float:
    """Pace loss from tyre age, including the post-cliff acceleration."""
    deg = compound.deg_rate_s * tyre_age + compound.deg_quad_s * tyre_age ** 2
    if tyre_age > compound.cliff_age_laps:
        deg += compound.cliff_rate_s * (tyre_age - compound.cliff_age_laps) ** 1.5
    return deg * circuit.degradation_multiplier * multiplier


def wetness_penalty_s(compound: Compound, wetness: float, circuit: Circuit) -> float:
    """Lap-time cost of the compound/track-wetness mismatch.

    Slicks on a wet track are catastrophic; full wets on a dry track
    overheat and are slow; intermediates sit in between.
    """
    if compound.is_wet_compound:
        # Wet tyres want water: penalty shrinks as wetness approaches grip,
        # and grows again if the track is far wetter than the tyre can clear.
        mismatch = abs(wetness - compound.wet_grip)
        return circuit.wet_penalty_s * 0.55 * mismatch ** 1.3 + (
            2.5 * max(0.0, wetness - compound.wet_grip) ** 2 * 10
        )
    return circuit.wet_penalty_s * (wetness ** 1.6) * (1.0 - compound.wet_grip)


def clean_air_lap_s(ctx: RaceContext, compound: Compound, tyre_age: float,
                    lap: int, scenario: Scenario) -> float:
    circuit = ctx.circuit
    wetness = min(1.0, wetness_at_lap(lap, ctx.race_laps, ctx.rain_scenario)
                  * scenario.wetness_scale)
    fuel_kg = START_FUEL_KG * max(0.0, 1.0 - (lap - 1) / max(ctx.race_laps, 1))
    # Hot tracks hurt softs most; cool tracks hurt hard-compound warm-up.
    temp_effect = (ctx.track_temp_c - 35.0) * 0.006 * (
        1.6 if compound.id == "soft" else 0.7 if compound.id == "hard" else 1.0
    )
    return (
        circuit.base_lap_time_s
        + compound.pace_offset_s
        + degradation_s(compound, tyre_age, circuit, scenario.degradation_multiplier)
        + fuel_kg * circuit.fuel_effect_s_per_kg
        + wetness_penalty_s(compound, wetness, circuit)
        + temp_effect
        + scenario.pace_offset_s
    )


def simulate_strategy(plan: StrategyPlan, ctx: RaceContext,
                      scenario: Scenario | None = None,
                      rng=None, keep_trace: bool = True) -> SimulationResult:
    """Simulate one strategy lap by lap. Deterministic unless rng/noise given."""
    scenario = scenario or Scenario()
    circuit = ctx.circuit
    pit_laps = set(plan.pit_laps)
    total = 0.0
    lap_times: list[float] = []
    pitted_under_sc = False
    neutralisation_excess = 0.0
    laps_since_pit = 99  # large => no rejoin-traffic penalty at race start

    # Map lap -> (compound, age at lap start). Age accrues slower under SC.
    tyre_age = 0.0
    compound_by_lap = {}
    for stint in plan.stints:
        for lap in range(stint.start_lap, stint.end_lap + 1):
            compound_by_lap[lap] = stint.compound
    fresh_laps = {s.start_lap for s in plan.stints[1:]}
    for lap in range(1, ctx.race_laps + 1):
        if lap in fresh_laps:
            tyre_age = 0.0
        compound = COMPOUNDS[compound_by_lap[lap]]
        under_sc = lap in scenario.safety_car_laps

        if under_sc:
            # Neutralised: everyone circulates at SC pace; only a sliver of
            # compound difference remains.
            lap_time = circuit.base_lap_time_s * SC_LAP_TIME_FACTOR \
                + compound.pace_offset_s * 0.15
            neutralisation_excess += circuit.base_lap_time_s \
                * (SC_LAP_TIME_FACTOR - 1.0)
        else:
            lap_time = clean_air_lap_s(ctx, compound, tyre_age, lap, scenario)
            # Traffic: opening laps in the pack + rejoining after a stop.
            # Worse where overtaking is hard and the driver starts further back.
            # Where overtaking is hard, traffic sticks for many laps: this
            # is what makes Monaco a one-stop track-position race.
            pack_span = 6.0 + 10.0 * circuit.overtaking_difficulty
            pack = max(0.0, 1.0 - (lap - 1) / pack_span) \
                * min(ctx.starting_position, 20) / 20.0
            rejoin_span = 4.0 + 14.0 * circuit.overtaking_difficulty
            rejoin = max(0.0, 1.0 - laps_since_pit / rejoin_span) \
                if laps_since_pit < 99 else 0.0
            traffic = (0.7 * pack + 1.15 * rejoin) * ctx.traffic_level \
                * (0.35 + circuit.overtaking_difficulty) * scenario.traffic_multiplier
            # Rejoining behind a DRS train where passing is near-impossible
            # (Monaco, Hungaroring, Singapore) costs far more than the
            # generic traffic term above.
            traffic += rejoin * circuit.overtaking_difficulty ** 2 \
                * 2.4 * ctx.traffic_level * scenario.traffic_multiplier
            lap_time += traffic
            if laps_since_pit == 1:
                lap_time += compound.warmup_s  # out-lap warm-up

        if lap in pit_laps:
            stop_index = plan.pit_laps.index(lap)
            extra = scenario.pit_extra_s[stop_index] \
                if stop_index < len(scenario.pit_extra_s) else 0.0
            loss = ctx.pit_loss_s + extra
            if under_sc:
                loss *= SC_PIT_LOSS_FACTOR
                pitted_under_sc = True
            lap_time += loss
            laps_since_pit = 0
        else:
            laps_since_pit += 1

        if rng is not None and scenario.lap_noise_s > 0:
            lap_time += rng.gauss(0.0, scenario.lap_noise_s)

        total += lap_time
        if keep_trace:
            lap_times.append(round(lap_time, 3))
        tyre_age += SC_WEAR_FACTOR if under_sc else 1.0

    return SimulationResult(total, lap_times, plan.pit_laps,
                            pitted_under_sc, neutralisation_excess)


# Backwards-compatible name from the original scaffold.
RaceState = dict
