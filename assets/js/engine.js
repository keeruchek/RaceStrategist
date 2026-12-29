/*
 * APEX Strategist simulation engine.
 * Pure JavaScript, no dependencies — the same code runs in the browser
 * (GitHub Pages) and under Node for tests.
 *
 * Model: physics-informed lap simulation + exhaustive legal-candidate
 * generation + seeded Monte Carlo ranking. Parameters are illustrative
 * demo calibration (see data.js), not fitted team/official data.
 */
(function (global) {
  'use strict';

  const DATA = global.STRATEGIST_DATA || (typeof require !== 'undefined' ? require('./data.js') : null);
  const { COMPOUNDS, CIRCUITS } = DATA;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    return sorted[base] + (sorted[base + 1] !== undefined ? rest * (sorted[base + 1] - sorted[base]) : 0);
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function normal(rng) {
    let u = 0, v = 0;
    while (!u) u = rng();
    while (!v) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function circuitById(id) {
    return CIRCUITS.find(c => c.id === id) || CIRCUITS[7];
  }

  function normalizeConfig(input) {
    const circuit = circuitById(input.circuit || 'silverstone');
    const laps = clamp(Math.round(input.laps || circuit.laps), 20, 90);
    return {
      circuit,
      laps,
      grid: clamp(Math.round(input.grid ?? 6), 1, 20),
      carPace: clamp(Number(input.carPace ?? 0), -1.5, 1.5),
      weather: ['dry', 'mixed', 'wet'].includes(input.weather) ? input.weather : 'dry',
      rainLap: clamp(Math.round(input.rainLap ?? Math.round(laps * 0.4)), 2, laps - 2),
      rainIntensity: clamp(Number(input.rainIntensity ?? 60), 5, 100) / 100,
      trackTemp: clamp(Number(input.trackTemp ?? circuit.trackTemp), 8, 55),
      degradation: clamp(Number(input.degradation ?? 100), 50, 180) / 100,
      pitLossDelta: clamp(Number(input.pitLossDelta ?? 0), -6, 8),
      safetyCarProb: clamp(Number(input.safetyCar ?? Math.round(circuit.safetyCar * 100)), 0, 95) / 100,
      traffic: clamp(Number(input.traffic ?? 45), 0, 100) / 100,
      risk: clamp(Number(input.risk ?? 50), 0, 100) / 100, // 0 = protect, 1 = attack
      objective: ['time', 'position', 'points'].includes(input.objective) ? input.objective : 'time',
      simulations: clamp(Math.round(input.simulations ?? 300), 40, 1500),
      seed: Math.round(input.seed ?? 20261229)
    };
  }

  /* Track wetness 0 (dry) → 1 (standing water) for a given lap. */
  function wetnessAt(lap, cfg, rainLapShift = 0, intensityScale = 1) {
    if (cfg.weather === 'dry') return 0;
    if (cfg.weather === 'wet') {
      const base = 0.55 + cfg.rainIntensity * 0.4;
      return clamp(base + Math.sin(lap / 9) * 0.05, 0.35, 1);
    }
    const start = cfg.rainLap + rainLapShift;
    if (lap < start) return 0;
    const ramp = clamp((lap - start + 1) / 6, 0, 1);
    const peak = (0.25 + cfg.rainIntensity * 0.7) * intensityScale;
    const easing = lap > start + 16 ? clamp(1 - (lap - start - 16) / 14, 0.35, 1) : 1;
    return clamp(ramp * peak * easing, 0, 1);
  }

  function compoundWeatherPenalty(compound, wetness) {
    if (compound.id === 'intermediate') return 1.55 + Math.abs(wetness - 0.48) * 6.4;
    if (compound.id === 'wet') return 4.35 + Math.abs(wetness - 0.88) * 7.6;
    return compound.offset + Math.pow(wetness, 1.45) * compound.wetPenalty;
  }

  function tyreDegradation(compound, age, cfg, degScale = 1) {
    const linear = compound.degradation * age;
    const cliff = age > compound.cliffAge
      ? compound.cliffRate * Math.pow(age - compound.cliffAge, 2)
      : 0;
    return (linear + cliff) * cfg.circuit.deg * cfg.degradation * degScale;
  }

  /**
   * Simulate one strategy lap by lap.
   * strategy: { compounds: ['medium','hard'], pitLaps: [24] }
   * Pit lap = lap at whose end the car stops; the loss lands on that lap.
   */
  function simulate(strategy, cfg, opts = {}) {
    const rng = opts.rng || null;
    const stochastic = Boolean(rng);
    const laps = cfg.laps;
    const circuit = cfg.circuit;

    // Scenario draws (fixed for the whole run so strategies face the same world
    // when the caller reseeds per candidate — common random numbers).
    const paceNoise = stochastic ? normal(rng) * 0.16 : 0;
    const degScale = stochastic ? clamp(1 + normal(rng) * 0.13, 0.65, 1.5) : 1;
    const rainShift = stochastic ? Math.round(normal(rng) * 3) : 0;
    const rainScale = stochastic ? clamp(1 + normal(rng) * 0.22, 0.45, 1.45) : 1;
    let scStart = -1, scEnd = -1;
    if (stochastic && rng() < cfg.safetyCarProb) {
      scStart = 3 + Math.floor(rng() * Math.max(4, laps - 10));
      scEnd = Math.min(laps - 2, scStart + 2 + Math.floor(rng() * 3));
    } else if (opts.safetyCarLap) {
      scStart = opts.safetyCarLap; scEnd = Math.min(laps - 2, scStart + 3);
    }

    const pitLaps = [...strategy.pitLaps];
    const compounds = [...strategy.compounds];
    let stintIndex = 0;
    let tyreAge = 0;
    let total = 0;
    let pitTimeLost = 0;
    let trafficLost = 0;
    let weatherLost = 0;
    const trace = opts.trace ? [] : null;
    const actualPits = [];
    let opportunisticPit = false;

    for (let lap = 1; lap <= laps; lap++) {
      const compound = COMPOUNDS[compounds[stintIndex]];
      const wetness = wetnessAt(lap, cfg, rainShift, rainScale);
      const underSC = scStart > 0 && lap >= scStart && lap <= scEnd;

      // Opportunistic safety-car stop: if a planned stop is near and the
      // tyre is old enough, the pit wall takes the cheap stop.
      if (underSC && lap === scStart && stintIndex < pitLaps.length) {
        const planned = pitLaps[stintIndex];
        if (planned - lap >= 0 && planned - lap <= 7 && tyreAge >= 9 && lap < laps - 6) {
          pitLaps[stintIndex] = lap;
          opportunisticPit = true;
        }
      }

      let lapTime = circuit.baseLap + cfg.carPace + paceNoise;
      lapTime += compoundWeatherPenalty(compound, wetness);
      lapTime += tyreDegradation(compound, tyreAge, cfg, degScale);
      lapTime += (laps - lap) * circuit.fuelEffect;              // fuel burn
      lapTime -= Math.min(lap * 0.011, 0.55);                    // track evolution
      lapTime += Math.abs(cfg.trackTemp - 30) * 0.011 * compound.tempSensitivity;
      if (tyreAge === 0 && lap > 1) lapTime += compound.warmup;  // out-lap warm-up
      if (lap === 1) lapTime += 2.2 + (cfg.grid - 1) * 0.14;     // start / launch

      // Dirty air: heavy early from a low grid slot, fading as the field spreads.
      const startTraffic = Math.max(0, cfg.grid - 1) * 0.045 * circuit.overtake
        * Math.exp(-lap / 16) * (0.4 + cfg.traffic);
      lapTime += startTraffic;
      trafficLost += startTraffic;

      if (wetness > 0.05 && !['intermediate', 'wet'].includes(compound.id)) {
        weatherLost += Math.pow(wetness, 1.45) * compound.wetPenalty;
      }
      if (underSC) lapTime += 13.5; // neutralised pace (common to all strategies)
      if (stochastic) lapTime += normal(rng) * 0.11;

      const isPitLap = stintIndex < pitLaps.length && lap === pitLaps[stintIndex];
      if (isPitLap && lap < laps) {
        let loss = circuit.pitLoss + cfg.pitLossDelta;
        if (underSC) loss *= 0.42;
        if (stochastic) {
          loss += Math.max(-1.2, normal(rng) * 0.75);            // pit execution
          const rejoin = rng() < cfg.traffic * 0.75
            ? rng() * 3.2 * circuit.overtake * (0.4 + cfg.traffic)
            : 0;
          loss += rejoin;
          trafficLost += rejoin;
        } else {
          const rejoin = cfg.traffic * 1.35 * circuit.overtake;
          loss += rejoin;
          trafficLost += rejoin;
        }
        lapTime += loss;
        pitTimeLost += loss;
        actualPits.push({ lap, from: compound.id, to: compounds[stintIndex + 1], loss, underSafetyCar: underSC });
      }

      total += lapTime;
      if (trace) {
        trace.push({
          lap, lapTime, cumulative: total, compound: compound.id,
          tyreAge, wetness, safetyCar: underSC, pit: isPitLap && lap < laps
        });
      }
      if (isPitLap && lap < laps) { stintIndex++; tyreAge = 0; }
      else tyreAge++;
    }

    return { total, trace, actualPits, pitTimeLost, trafficLost, weatherLost, opportunisticPit, safetyCar: scStart > 0 ? { start: scStart, end: scEnd } : null };
  }

  function stintsOf(strategy, laps) {
    const bounds = [1, ...strategy.pitLaps.map(l => l + 1), laps + 1];
    return strategy.compounds.map((compound, i) => ({
      compound, startLap: bounds[i], endLap: bounds[i + 1] - 1,
      length: bounds[i + 1] - bounds[i]
    }));
  }

  function sequencesFor(cfg, stops) {
    const dry = ['soft', 'medium', 'hard'];
    const out = [];
    const build = (seq) => {
      if (seq.length === stops + 1) {
        if (cfg.weather === 'dry' && new Set(seq).size < 2) return;
        out.push(seq);
        return;
      }
      const pool = cfg.weather === 'dry' ? dry
        : cfg.weather === 'wet' ? ['intermediate', 'wet']
        : [...dry, 'intermediate'];
      for (const c of pool) {
        if (seq[seq.length - 1] === c && cfg.weather === 'dry') continue;
        if (cfg.weather === 'mixed' && seq.length && c === 'intermediate' && seq[0] === 'intermediate' && stops === 1) continue;
        build([...seq, c]);
      }
    };
    build([]);
    // In mixed weather keep the set decision-relevant: start dry→inter or inter→dry etc.
    return cfg.weather === 'mixed'
      ? out.filter(s => s.includes('intermediate') || stops >= 2)
      : out;
  }

  function pitLapGrid(cfg, stops) {
    const laps = cfg.laps;
    const step = laps > 62 ? 3 : 2;
    const minStint = 7;
    const grids = [];
    const build = (chosen, earliest) => {
      if (chosen.length === stops) { grids.push([...chosen]); return; }
      const remaining = stops - chosen.length;
      const latest = laps - minStint * remaining;
      for (let lap = earliest; lap <= latest; lap += step) {
        chosen.push(lap);
        build(chosen, lap + minStint);
        chosen.pop();
      }
    };
    build([], minStint);
    return grids;
  }

  function generateCandidates(cfg) {
    const candidates = [];
    for (let stops = 1; stops <= 3; stops++) {
      if (cfg.weather === 'wet' && stops === 3) continue;
      const grids = pitLapGrid(cfg, stops);
      for (const compounds of sequencesFor(cfg, stops)) {
        for (const pitLaps of grids) {
          // Skip absurd stint lengths for the compound's life.
          const stints = stintsOf({ compounds, pitLaps }, cfg.laps);
          if (stints.some(s => s.length > COMPOUNDS[s.compound].maxLife + 8)) continue;
          candidates.push({ compounds, pitLaps, stops });
        }
      }
    }
    return candidates;
  }

  function scoreDistribution(times, cfg, benchmark) {
    const sorted = [...times].sort((a, b) => a - b);
    const m = mean(times);
    const sd = Math.sqrt(mean(times.map(t => (t - m) ** 2)));
    const p10 = quantile(sorted, 0.10);
    const p50 = quantile(sorted, 0.50);
    const p90 = quantile(sorted, 0.90);
    // Risk: protectors (risk→0) pay for tail risk; attackers chase upside.
    const tailPenalty = (1 - cfg.risk) * 0.55 * Math.max(0, p90 - m);
    const upsideBonus = cfg.risk * 0.30 * Math.max(0, m - p10);
    let score = m + tailPenalty - upsideBonus;
    // Position/points objectives value beating the rival benchmark, not raw time.
    const winProb = times.filter(t => t < benchmark - 6).length / times.length;
    const podiumProb = times.filter(t => t < benchmark + 4).length / times.length;
    const pointsProb = times.filter(t => t < benchmark + 38).length / times.length;
    if (cfg.objective === 'position') score -= winProb * 14 + podiumProb * 7;
    if (cfg.objective === 'points') score -= pointsProb * 10 + podiumProb * 3;
    return { mean: m, sd, p10, p50, p90, score, winProb, podiumProb, pointsProb };
  }

  function pitWindows(strategy, cfg, baseTotal) {
    return strategy.pitLaps.map((pitLap, i) => {
      let lo = pitLap, hi = pitLap;
      for (let delta = -7; delta <= 7; delta++) {
        if (!delta) continue;
        const trial = { compounds: strategy.compounds, pitLaps: strategy.pitLaps.map((p, j) => j === i ? p + delta : p) };
        const stints = stintsOf(trial, cfg.laps);
        if (stints.some(s => s.length < 5)) continue;
        const total = simulate(trial, cfg).total;
        if (total <= baseTotal + 1.6) {
          lo = Math.min(lo, pitLap + delta);
          hi = Math.max(hi, pitLap + delta);
        }
      }
      return { stop: i + 1, targetLap: pitLap, windowStart: lo, windowEnd: hi };
    });
  }

  function decisionIntel(best, cfg) {
    const firstPit = best.pitLaps[0];
    const startCompound = COMPOUNDS[best.compounds[0]];
    const nextCompound = COMPOUNDS[best.compounds[1] || best.compounds[0]];
    // Undercut power: fresh-tyre gain over the first 3 laps after stopping,
    // versus a rival staying out on the ageing starting compound.
    let undercutGain = 0;
    for (let age = 0; age < 3; age++) {
      const rival = compoundWeatherPenalty(startCompound, wetnessAt(firstPit + age, cfg))
        + tyreDegradation(startCompound, firstPit + age, cfg);
      const fresh = compoundWeatherPenalty(nextCompound, wetnessAt(firstPit + age, cfg))
        + tyreDegradation(nextCompound, age, cfg) + (age === 0 ? nextCompound.warmup : 0);
      undercutGain += rival - fresh;
    }
    const extend = simulate(
      { compounds: best.compounds, pitLaps: best.pitLaps.map((p, i) => i === 0 ? p + 4 : p) }, cfg
    ).total;
    const pitNow = simulate(
      { compounds: best.compounds, pitLaps: best.pitLaps.map((p, i) => i === 0 ? Math.max(6, p - 4) : p) }, cfg
    ).total;
    const scValue = (cfg.circuit.pitLoss + cfg.pitLossDelta) * (1 - 0.42);
    const crossover = cfg.weather === 'dry' ? null : (() => {
      for (let lap = 1; lap <= cfg.laps; lap++) {
        if (wetnessAt(lap, cfg) >= 0.34) return lap;
      }
      return null;
    })();
    return {
      undercutGain,
      undercutVerdict: undercutGain > 2.4 ? 'Strong — fresh tyre pays back fast'
        : undercutGain > 1.0 ? 'Viable if the rejoin is clean'
        : 'Weak — track position is worth more',
      extendDelta: extend - best.deterministicTotal,
      earlyDelta: pitNow - best.deterministicTotal,
      safetyCarPitSaving: scValue,
      safetyCarProb: cfg.safetyCarProb,
      crossoverLap: crossover,
      cliffLap: Math.min(cfg.laps, COMPOUNDS[best.compounds[0]].cliffAge + 1)
    };
  }

  function rationale(best, alternatives, cfg) {
    const notes = [];
    const seq = best.compounds.map(c => COMPOUNDS[c].name).join(' → ');
    notes.push(`${seq} over ${best.stops} stop${best.stops > 1 ? 's' : ''} minimises the ${cfg.objective === 'time' ? 'risk-adjusted race time' : cfg.objective + ' objective'} across ${cfg.simulations} simulated races.`);
    const bestOtherStops = alternatives.find(a => a.stops !== best.stops);
    if (bestOtherStops) {
      const delta = bestOtherStops.stats.mean - best.stats.mean;
      notes.push(`The best ${bestOtherStops.stops}-stop alternative is ${Math.abs(delta).toFixed(1)}s ${delta >= 0 ? 'slower' : 'faster on raw time but weaker on the chosen objective'} in expectation.`);
    }
    if (cfg.circuit.overtake > 0.7) notes.push(`${cfg.circuit.name} punishes losing track position, so the model protects clean air and rejoin quality over raw tyre pace.`);
    if (cfg.circuit.deg * cfg.degradation > 1.15) notes.push('High tyre energy at this circuit makes the degradation cliff, not pit loss, the binding constraint.');
    if (cfg.weather !== 'dry') notes.push('Weather timing dominates: the crossover to intermediates is worth more than a lap or two of stint optimisation.');
    if (cfg.safetyCarProb > 0.5) notes.push(`With a ${(cfg.safetyCarProb * 100).toFixed(0)}% safety-car chance, keeping a stop flexible has real option value — the simulator takes the cheap stop when it appears.`);
    if (best.stats.sd > 14) notes.push('Outcome spread is wide; treat the pit window, not the target lap, as the decision.');
    return notes;
  }

  /**
   * Full optimisation: deterministic sweep → diverse shortlist → Monte Carlo.
   */
  function optimise(input) {
    const cfg = normalizeConfig(input);
    const candidates = generateCandidates(cfg);
    const evaluated = candidates.map(c => ({ ...c, deterministicTotal: simulate(c, cfg).total }));
    evaluated.sort((a, b) => a.deterministicTotal - b.deterministicTotal);

    // Diverse shortlist: best overall + best per stop count + distinct sequences.
    const shortlist = [];
    const seen = new Set();
    const push = (c) => {
      const key = c.compounds.join('-') + '@' + c.pitLaps.join(',');
      if (!seen.has(key) && shortlist.length < 18) { seen.add(key); shortlist.push(c); }
    };
    evaluated.slice(0, 8).forEach(push);
    for (let stops = 1; stops <= 3; stops++) {
      evaluated.filter(c => c.stops === stops).slice(0, 4).forEach(push);
    }
    const seqSeen = new Set(shortlist.map(c => c.compounds.join('-')));
    for (const c of evaluated) {
      if (shortlist.length >= 18) break;
      const key = c.compounds.join('-');
      if (!seqSeen.has(key)) { seqSeen.add(key); push(c); }
    }

    const benchmark = evaluated[0].deterministicTotal + (cfg.grid - 1) * 1.1;
    const ranked = shortlist.map(candidate => {
      const times = [];
      let scPits = 0;
      for (let i = 0; i < cfg.simulations; i++) {
        // Common random numbers: every candidate faces the same scenario set.
        const rng = mulberry32(cfg.seed + i * 7919);
        const result = simulate(candidate, cfg, { rng });
        times.push(result.total);
        if (result.opportunisticPit) scPits++;
      }
      return {
        ...candidate,
        stints: stintsOf(candidate, cfg.laps),
        stats: scoreDistribution(times, cfg, benchmark),
        times,
        safetyCarPitRate: scPits / cfg.simulations
      };
    }).sort((a, b) => a.stats.score - b.stats.score);

    const best = ranked[0];
    best.windows = pitWindows(best, cfg, best.deterministicTotal);
    best.trace = simulate(best, cfg, { trace: true }).trace;
    const runnerUp = ranked[1];
    if (runnerUp) runnerUp.trace = simulate(runnerUp, cfg, { trace: true }).trace;

    return {
      config: cfg,
      candidatesEvaluated: evaluated.length,
      ranked,
      best,
      intel: decisionIntel(best, cfg),
      rationale: rationale(best, ranked.slice(1), cfg),
      benchmark
    };
  }

  /**
   * Deterministic 20-car field for the playback view. Rivals run varied
   * plausible strategies; the user car runs the recommended one.
   */
  function simulateField(input, userStrategy) {
    const cfg = normalizeConfig(input);
    const rng = mulberry32(cfg.seed ^ 0x9e3779b9);
    const rivalPlans = [
      { compounds: ['medium', 'hard'], pitLaps: [Math.round(cfg.laps * 0.46)] },
      { compounds: ['soft', 'medium', 'medium'], pitLaps: [Math.round(cfg.laps * 0.28), Math.round(cfg.laps * 0.62)] },
      { compounds: ['medium', 'medium', 'soft'], pitLaps: [Math.round(cfg.laps * 0.34), Math.round(cfg.laps * 0.7)] },
      { compounds: ['hard', 'medium'], pitLaps: [Math.round(cfg.laps * 0.58)] },
      { compounds: ['soft', 'hard'], pitLaps: [Math.round(cfg.laps * 0.32)] },
      { compounds: ['medium', 'soft', 'medium'], pitLaps: [Math.round(cfg.laps * 0.38), Math.round(cfg.laps * 0.72)] }
    ];
    if (cfg.weather !== 'dry') {
      rivalPlans.splice(0, rivalPlans.length,
        { compounds: ['medium', 'intermediate'], pitLaps: [cfg.rainLap] },
        { compounds: ['intermediate', 'intermediate'], pitLaps: [Math.round(cfg.laps * 0.5)] },
        { compounds: ['soft', 'intermediate', 'medium'], pitLaps: [cfg.rainLap + 2, Math.round(cfg.laps * 0.78)] },
        { compounds: ['intermediate', 'medium'], pitLaps: [Math.round(cfg.laps * 0.55)] }
      );
    }
    const cars = [];
    for (let i = 0; i < 20; i++) {
      const isUser = i === cfg.grid - 1;
      const pace = isUser ? cfg.carPace : -0.85 + i * 0.115 + normal(rng) * 0.07;
      const plan = isUser ? userStrategy : rivalPlans[i % rivalPlans.length];
      const jittered = isUser ? plan : {
        compounds: plan.compounds,
        pitLaps: plan.pitLaps.map(p => clamp(p + Math.round(normal(rng) * 2), 6, cfg.laps - 6))
      };
      const carCfg = { ...cfg, grid: i + 1, carPace: pace };
      const result = simulate(jittered, carCfg, { trace: true });
      cars.push({
        id: isUser ? 'YOU' : 'CAR ' + String(i + 1).padStart(2, '0'),
        isUser, grid: i + 1, pace, strategy: jittered, trace: result.trace,
        total: result.total
      });
    }
    return { config: cfg, cars };
  }

  function evaluateCustom(input, compounds, pitLaps) {
    const cfg = normalizeConfig(input);
    const strategy = { compounds, pitLaps, stops: pitLaps.length };
    const deterministic = simulate(strategy, cfg, { trace: true });
    const times = [];
    for (let i = 0; i < cfg.simulations; i++) {
      times.push(simulate(strategy, cfg, { rng: mulberry32(cfg.seed + i * 7919) }).total);
    }
    return {
      strategy: { ...strategy, stints: stintsOf(strategy, cfg.laps) },
      deterministicTotal: deterministic.total,
      trace: deterministic.trace,
      stats: scoreDistribution(times, cfg, deterministic.total)
    };
  }

  const engine = {
    COMPOUNDS, CIRCUITS, clamp, circuitById, normalizeConfig, wetnessAt,
    simulate, stintsOf, generateCandidates, optimise, simulateField,
    evaluateCustom, mulberry32
  };
  global.STRATEGIST_ENGINE = engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = engine;
})(typeof window !== 'undefined' ? window : globalThis);
