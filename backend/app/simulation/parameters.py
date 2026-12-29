"""Circuit and tyre-compound parameters for the simulation core.

IMPORTANT — honesty note: every number in this module is an *illustrative
demo calibration*, hand-set to plausible Formula 1 magnitudes so the
simulator behaves sensibly (softs are faster and wear out sooner, Monaco
pit loss is huge, Singapore has frequent safety cars, ...).  Nothing here
is fitted to telemetry, and no ML model is involved.  Treat outputs as
"what-if" exploration, not predictions.
"""
from __future__ import annotations

from dataclasses import dataclass

CALIBRATION_LABEL = (
    "Illustrative demo calibration (hand-set, plausible F1 magnitudes). "
    "Not fitted to telemetry; no trained ML model is connected."
)


@dataclass(frozen=True)
class Compound:
    """A tyre compound's pace / wear characteristics (dry reference)."""

    id: str                 # "soft" | "medium" | "hard" | "intermediate" | "wet"
    name: str
    short: str              # S / M / H / I / W
    pace_offset_s: float    # lap-time offset vs. the circuit base lap (dry, new)
    deg_rate_s: float       # linear degradation, seconds per lap of age
    deg_quad_s: float       # quadratic degradation coefficient
    cliff_age_laps: float   # age after which wear accelerates sharply
    cliff_rate_s: float     # extra seconds per lap beyond the cliff (power 1.5)
    warmup_s: float         # out-lap warm-up penalty on a fresh set
    wet_grip: float         # 0..1 suitability as track wetness -> 1
    max_stint_frac: float   # sensible max stint length as a fraction of race
    is_wet_compound: bool = False


COMPOUNDS: dict[str, Compound] = {
    c.id: c
    for c in [
        Compound("soft", "Soft", "S", pace_offset_s=-0.45, deg_rate_s=0.040,
                 deg_quad_s=0.0005, cliff_age_laps=18, cliff_rate_s=0.045,
                 warmup_s=0.4, wet_grip=0.05, max_stint_frac=0.40),
        Compound("medium", "Medium", "M", pace_offset_s=0.0, deg_rate_s=0.027,
                 deg_quad_s=0.00035, cliff_age_laps=28, cliff_rate_s=0.04,
                 warmup_s=0.7, wet_grip=0.08, max_stint_frac=0.58),
        Compound("hard", "Hard", "H", pace_offset_s=0.40, deg_rate_s=0.018,
                 deg_quad_s=0.0002, cliff_age_laps=40, cliff_rate_s=0.03,
                 warmup_s=1.1, wet_grip=0.10, max_stint_frac=0.78),
        Compound("intermediate", "Intermediate", "I", pace_offset_s=1.6,
                 deg_rate_s=0.045, deg_quad_s=0.0012, cliff_age_laps=22,
                 cliff_rate_s=0.04, warmup_s=0.5, wet_grip=0.75,
                 max_stint_frac=0.62, is_wet_compound=True),
        Compound("wet", "Full Wet", "W", pace_offset_s=3.2, deg_rate_s=0.035,
                 deg_quad_s=0.0008, cliff_age_laps=28, cliff_rate_s=0.03,
                 warmup_s=0.6, wet_grip=1.0, max_stint_frac=0.75,
                 is_wet_compound=True),
    ]
}

DRY_COMPOUNDS = ("soft", "medium", "hard")
WET_COMPOUNDS = ("intermediate", "wet")


@dataclass(frozen=True)
class Circuit:
    id: str
    name: str
    country: str
    default_laps: int
    length_km: float
    base_lap_time_s: float      # clean-air lap on a new medium, low fuel, dry
    pit_loss_s: float           # total time lost pitting under green flag
    degradation_multiplier: float  # >1 = abrasive / high-energy circuit
    fuel_effect_s_per_kg: float
    safety_car_probability: float  # chance of >=1 safety car in the race
    overtaking_difficulty: float   # 0 (easy) .. 1 (Monaco)
    wet_penalty_s: float        # extra lap time at full wetness on slicks


_CIRCUITS = [
    Circuit("monaco", "Monaco", "Monaco", 78, 3.337, 74.5, 21.0, 0.75, 0.028, 0.55, 0.98, 14.0),
    Circuit("silverstone", "Silverstone", "United Kingdom", 52, 5.891, 90.0, 21.5, 1.25, 0.032, 0.35, 0.45, 17.0),
    Circuit("monza", "Monza", "Italy", 53, 5.793, 82.5, 24.0, 0.85, 0.030, 0.30, 0.30, 16.0),
    Circuit("spa", "Spa-Francorchamps", "Belgium", 44, 7.004, 106.0, 21.0, 1.05, 0.035, 0.45, 0.35, 19.0),
    Circuit("suzuka", "Suzuka", "Japan", 53, 5.807, 92.5, 23.0, 1.20, 0.032, 0.35, 0.70, 17.0),
    Circuit("bahrain", "Bahrain", "Bahrain", 57, 5.412, 93.5, 22.5, 1.45, 0.031, 0.40, 0.35, 15.0),
    Circuit("singapore", "Singapore", "Singapore", 62, 4.940, 94.0, 26.0, 0.90, 0.030, 0.70, 0.85, 16.0),
    Circuit("abu_dhabi", "Abu Dhabi", "UAE", 58, 5.281, 87.0, 21.5, 1.00, 0.030, 0.35, 0.55, 15.0),
    Circuit("melbourne", "Melbourne", "Australia", 58, 5.278, 80.5, 21.0, 0.95, 0.029, 0.50, 0.60, 15.0),
    Circuit("montreal", "Montreal", "Canada", 70, 4.361, 74.0, 20.5, 0.82, 0.027, 0.60, 0.40, 14.0),
    Circuit("austin", "Austin (COTA)", "USA", 56, 5.513, 96.5, 22.0, 1.15, 0.033, 0.45, 0.40, 17.0),
    Circuit("zandvoort", "Zandvoort", "Netherlands", 72, 4.259, 72.5, 20.5, 1.10, 0.026, 0.45, 0.80, 13.0),
    Circuit("barcelona", "Barcelona", "Spain", 66, 4.657, 78.5, 22.0, 1.30, 0.029, 0.30, 0.65, 14.0),
    Circuit("hungaroring", "Hungaroring", "Hungary", 70, 4.381, 77.5, 20.0, 0.95, 0.027, 0.40, 0.85, 13.0),
]

CIRCUITS: dict[str, Circuit] = {c.id: c for c in _CIRCUITS}

# Accept display names and common aliases, case-insensitively.
_ALIASES = {
    "spa-francorchamps": "spa",
    "spa francorchamps": "spa",
    "yas marina": "abu_dhabi",
    "abu dhabi": "abu_dhabi",
    "cota": "austin",
    "circuit of the americas": "austin",
    "albert park": "melbourne",
    "sakhir": "bahrain",
    "marina bay": "singapore",
    "gilles villeneuve": "montreal",
    "catalunya": "barcelona",
    "mogyorod": "hungaroring",
}


def get_circuit(name_or_id: str) -> Circuit:
    """Resolve a circuit by id, display name, or alias. Raises KeyError."""
    key = name_or_id.strip().lower().replace("-", "_").replace(" ", "_")
    if key in CIRCUITS:
        return CIRCUITS[key]
    alias = _ALIASES.get(name_or_id.strip().lower())
    if alias:
        return CIRCUITS[alias]
    for circuit in CIRCUITS.values():
        if circuit.name.lower() == name_or_id.strip().lower():
            return circuit
    raise KeyError(
        f"Unknown circuit {name_or_id!r}. Known circuits: "
        + ", ".join(sorted(c.name for c in CIRCUITS.values()))
    )


def circuit_to_dict(circuit: Circuit) -> dict:
    return {
        "id": circuit.id,
        "name": circuit.name,
        "country": circuit.country,
        "default_laps": circuit.default_laps,
        "length_km": circuit.length_km,
        "base_lap_time_s": circuit.base_lap_time_s,
        "pit_loss_s": circuit.pit_loss_s,
        "degradation_multiplier": circuit.degradation_multiplier,
        "safety_car_probability": circuit.safety_car_probability,
        "overtaking_difficulty": circuit.overtaking_difficulty,
        "calibration": CALIBRATION_LABEL,
    }
