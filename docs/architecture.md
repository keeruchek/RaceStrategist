# Architecture

APEX is a **simulation-first** strategist with two interchangeable cores:

| Core | Location | Runs where | Purpose |
|---|---|---|---|
| JavaScript engine | `assets/js/engine.js` | Browser (GitHub Pages), Node (tests) | The public product — zero-install, offline-capable |
| Python engine | `backend/app/` | FastAPI service | API access; integration point for data/ML |

Both implement the same model structure; parameter packs are calibrated
independently per surface, so exact recommendations can differ.

## Lap model

For each lap, lap time is the sum of:

- circuit base pace + car pace offset
- compound pace offset, or a weather-mismatch penalty driven by a
  track-wetness state (0 dry → 1 standing water)
- tyre degradation: linear wear + quadratic cliff beyond a compound-specific
  age, scaled by circuit tyre energy and the user's degradation dial
- fuel-burn benefit (faster as the car lightens)
- track evolution (rubbering-in), temperature sensitivity, out-lap warm-up
- dirty-air traffic from grid position, decaying as the field spreads
- pit-lane loss on stop laps (discounted under safety car) + rejoin traffic
- neutralised pace under safety car

Parameters live in `assets/js/data.js` (JS) and the backend data module.
They are **illustrative calibration values** with a documented replacement
path: fit them from FastF1/OpenF1 exports and record provenance per value.

## Optimisation pipeline

1. **Generate** every legal candidate: 1–3 stops, compound sequences
   (dry races require ≥2 compounds), pit laps on a 2–3 lap grid with minimum
   stint lengths and compound life caps.
2. **Sweep** deterministically; keep a diverse shortlist of 18 (best overall,
   best per stop count, distinct sequences).
3. **Monte Carlo** each shortlisted strategy (120–700 races) with *common
   random numbers* — identical scenario seeds per candidate — sampling pace
   and degradation uncertainty, pit execution, safety cars with opportunistic
   cheap stops, rain-onset shifts and rejoin traffic.
4. **Rank** by expected time adjusted for tail risk/upside (risk dial) and
   objective (time / position / points vs a rival benchmark).
5. **Explain**: pit windows (laps within 1.6s of optimal when sliding each
   stop), undercut gain over 3 laps, extend/early-stop deltas, safety-car
   stop value, cliff and crossover laps, outcome probabilities, rationale.

## Frontend

Plain HTML/CSS/JS — no build step, so GitHub Pages serves the repository
root directly. Charts are hand-drawn on `<canvas>`; the circuit map and
timing tower are SVG/DOM. The UI is responsive, keyboard-accessible, respects
`prefers-reduced-motion`, and prints as a clean strategy sheet.

## Data roadmap

`configs/data_sources.yaml` lists intended sources (FastF1, OpenF1,
Open-Meteo, Jolpica, FIA/Pirelli publications). Ingestion adapters under
`backend/app/data/ingestion/` are the seam where raw pulls become the
canonical tables in `docs/data_dictionary.md`. Models must be evaluated per
`docs/model_evaluation.md` (event-level splits, strategy regret) before any
fitted parameter replaces demo calibration.
