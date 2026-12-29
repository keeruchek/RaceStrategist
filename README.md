# APEX — Digital Race Strategist

**A Formula 1 pit wall that runs entirely in your browser.**

APEX evaluates every legal tyre strategy for a Grand Prix, simulates each one
lap by lap, stress-tests the best candidates across hundreds of Monte Carlo
races (weather shifts, safety cars, traffic, slow pit stops), and returns a
recommendation the way a real strategist would: a tyre sequence, a pit
*window* rather than a single lap, the uncertainty around it, and the
reasoning — including undercut power, tyre-cliff timing and safety-car option
value.

No build step. No framework. No server. Plain HTML, CSS and JavaScript,
deployed to GitHub Pages by the included workflow. A companion Python/FastAPI
backend is included for API use and future ML model integration.

> **Honest status:** circuit and tyre parameters in
> [`assets/js/data.js`](assets/js/data.js) are transparent, illustrative
> calibration values — not official data and not fitted ML models. The engine
> is structured so FastF1/OpenF1-fitted parameters can replace them. Treat
> outputs as decision-support exploration, not predictions.

---

## What it does

- **Exhaustive strategy search** — all 1-, 2- and 3-stop compound sequences
  across a pit-lap grid (tens of thousands of candidates), respecting the
  two-compound dry-race rule.
- **Lap-by-lap simulation** — compound pace, nonlinear degradation with a
  cliff, fuel burn, track evolution, temperature sensitivity, warm-up laps,
  dirty-air traffic, pit-lane loss and rejoin traffic.
- **Weather modelling** — dry / mixed / wet scenarios with a track-wetness
  state and a computed intermediate crossover lap.
- **Monte Carlo ranking** — the diverse shortlist is re-raced hundreds of
  times with common random numbers: pace/degradation uncertainty, pit
  execution variance, safety cars (including opportunistic cheap stops),
  rain-onset shifts and rejoin traffic.
- **Risk-aware objectives** — optimise for race time, finishing position or
  points, with a protect↔attack risk dial that prices tail risk vs upside.
- **Pit windows** — every stop is reported as a window of laps within 1.6s of
  optimal, not a false-precision single lap.
- **Decision intelligence** — undercut gain, extend-vs-pit-early deltas,
  safety-car stop value, cliff lap, win/podium/points probabilities.
- **Full-field playback** — a 20-car deterministic race with a live timing
  tower, tyre ages, gaps and a stylised circuit map you can play or scrub.
- **Strategy lab** — build your own stint plan and race it against the
  recommendation under identical simulated worlds.
- **Exports** — strategy JSON, lap-trace CSV, copyable pit-wall summary and a
  printable strategy sheet.
- **16 circuits, 4 scenario presets** (Monaco track position, Silverstone tyre
  energy, Spa rain crossover, Singapore safety car).

## Quick start

### Just open it
Open `index.html` in a browser. That's it — the strategist runs offline
(Google Fonts degrade gracefully to system fonts).

### Local server
```bash
npm run serve          # python3 -m http.server 8000
# → http://localhost:8000
```

### Tests
```bash
npm test               # Node engine tests (no dependencies)
cd backend && python -m unittest discover -s tests -v
```

## Deploy to GitHub Pages

1. Create a new GitHub repository (e.g. `f1-race-strategist`).
2. Upload this project's files to the repository root — or push with git:
   ```bash
   git init
   git add .
   git commit -m "APEX digital race strategist"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/f1-race-strategist.git
   git push -u origin main
   ```
3. In the repository, go to **Settings → Pages → Build and deployment** and
   choose **GitHub Actions**.
4. The included [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml)
   publishes the static site on every push to `main`. Your strategist will be
   live at `https://YOUR_USERNAME.github.io/f1-race-strategist/`.

Because the site is plain static files at the repository root, **Settings →
Pages → Deploy from a branch → `main` / (root)** also works without Actions.

## Python backend (optional API)

The same simulation approach is implemented in Python behind FastAPI, for
programmatic use and as the integration point for future data/ML work:

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
# → http://localhost:8000/docs
```

Endpoints: `GET /health`, `GET /api/v1/circuits`, `POST /api/v1/strategy`.

GitHub Pages cannot run Python — host the API separately (Render, Fly.io,
Railway, …) if you need it. The website does not depend on it.

## Repository layout

```text
.
├── index.html                  # GitHub Pages entry point
├── 404.html
├── assets/
│   ├── css/styles.css          # pit-wall dark theme, responsive, print sheet
│   ├── js/data.js              # circuit + tyre parameter pack (illustrative)
│   ├── js/engine.js            # simulator + optimiser + Monte Carlo (pure JS)
│   ├── js/app.js               # UI controller, charts, playback, exports
│   └── favicon.svg
├── tests/engine.test.js        # Node test suite for the engine
├── backend/                    # FastAPI companion engine
│   ├── app/                    # api · schemas · simulation · optimization · data
│   └── tests/
├── configs/                    # data-source + season rule templates
├── docs/                       # architecture, data dictionary, evaluation
├── data/                       # local datasets (git-ignored)
└── .github/workflows/          # Pages deploy + CI
```

## How the model works

1. **Simulate** — each candidate strategy is driven lap by lap with the
   physics-informed terms listed above.
2. **Sweep** — every legal sequence/pit-lap combination is scored
   deterministically; a diverse shortlist (best overall, best per stop count,
   distinct sequences) survives.
3. **Stress-test** — the shortlist faces hundreds of seeded Monte Carlo
   worlds with common random numbers, so comparisons are apples-to-apples.
4. **Rank** — expected time adjusted for tail risk/upside and the chosen
   objective (time, position or points).
5. **Explain** — pit windows, deltas vs alternatives, undercut/cliff/SC
   analysis and a plain-language rationale.

See [`docs/architecture.md`](docs/architecture.md) for the full design and
[`docs/model_evaluation.md`](docs/model_evaluation.md) for how fitted models
should be validated before replacing the demo calibration.

## Roadmap

- [ ] FastF1/OpenF1 ingestion into the canonical schema (`docs/data_dictionary.md`)
- [ ] Fitted lap-time and degradation models with event-level backtesting
- [ ] Calibrated circuit parameter pack with provenance per value
- [ ] Rival-strategy inference and live-race mode
- [ ] Season-versioned FIA/Pirelli rulesets (`configs/`)

## Responsible claims

Independent research/portfolio project. Not affiliated with Formula 1, the
FIA, Pirelli or any racing team. F1 names and marks belong to their respective
owners. Check each data provider's terms before redistributing collected data.

## License

MIT — see [LICENSE](LICENSE).
