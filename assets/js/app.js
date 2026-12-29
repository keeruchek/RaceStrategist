/* APEX Strategist — UI controller. Engine lives in engine.js (pure, tested). */
(function () {
  'use strict';
  const { COMPOUNDS, CIRCUITS, PRESETS } = window.STRATEGIST_DATA;
  const E = window.STRATEGIST_ENGINE;
  const $ = id => document.getElementById(id);

  const TRACK_PATHS = [
    'M70 210 C40 150 80 70 150 62 C205 56 225 96 285 84 C350 71 392 118 372 176 C354 228 285 224 238 248 C185 275 96 268 70 210 Z',
    'M58 150 C58 84 128 44 205 58 C270 70 292 34 348 58 C398 80 390 150 344 176 C300 201 318 246 252 258 C180 271 58 238 58 150 Z',
    'M92 248 C44 214 52 128 104 96 C142 72 138 38 196 40 C252 42 262 84 318 82 C378 80 402 140 366 190 C334 235 262 218 214 246 C168 273 128 272 92 248 Z',
    'M66 196 C46 128 104 58 178 66 C226 71 238 112 292 104 C352 95 396 138 374 198 C354 252 272 238 220 260 C160 285 82 258 66 196 Z'
  ];

  const state = {
    weather: 'dry',
    objective: 'time',
    result: null,
    selected: 0,
    field: null,
    playing: false,
    lapFloat: 1,
    lastFrame: null,
    runTimer: null
  };

  /* ── Formatting ─────────────────────────────────────────── */
  const fmtTime = s => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return `${h}:${String(m).padStart(2, '0')}:${sec.toFixed(1).padStart(4, '0')}`;
  };
  const fmtDelta = s => `${s >= 0 ? '+' : '−'}${Math.abs(s).toFixed(1)}s`;
  const fmtPct = p => `${Math.round(p * 100)}%`;
  const compound = id => COMPOUNDS[id];
  const seqLabel = s => s.compounds.map(c => compound(c).name).join(' → ');

  let toastTimer;
  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2800);
  }

  /* ── Controls ───────────────────────────────────────────── */
  function populateCircuits() {
    $('circuit').innerHTML = CIRCUITS.map(c =>
      `<option value="${c.id}">${c.gp} — ${c.name}</option>`).join('');
    $('circuit').value = 'silverstone';
  }

  function applyCircuitDefaults() {
    const c = E.circuitById($('circuit').value);
    $('laps').value = c.laps;
    $('trackTemp').value = c.trackTemp;
    $('safetyCar').value = Math.round(c.safetyCar * 100);
    $('rainLap').max = Math.max(4, c.laps - 4);
    if (Number($('rainLap').value) > c.laps - 4) $('rainLap').value = Math.round(c.laps * 0.4);
    const d = TRACK_PATHS[c.shape % TRACK_PATHS.length];
    $('heroTrackPath').setAttribute('d', d);
    $('heroTrackLine').setAttribute('d', d);
    $('racePathBase').setAttribute('d', d);
    $('racePath').setAttribute('d', d);
    syncOutputs();
  }

  function syncOutputs() {
    const pace = Number($('carPace').value);
    $('carPaceOut').textContent = `${pace >= 0 ? '+' : '−'}${Math.abs(pace).toFixed(2)}s / lap`;
    $('rainLapOut').textContent = $('rainLap').value;
    $('rainIntensityOut').textContent = `${$('rainIntensity').value}%`;
    $('trackTempOut').textContent = `${$('trackTemp').value}°C`;
    $('degradationOut').textContent = `${$('degradation').value}%`;
    const pit = Number($('pitLossDelta').value);
    $('pitLossDeltaOut').textContent = `${pit >= 0 ? '+' : '−'}${Math.abs(pit).toFixed(1)}s`;
    $('safetyCarOut').textContent = `${$('safetyCar').value}%`;
    $('trafficOut').textContent = `${$('traffic').value}%`;
    const risk = Number($('risk').value);
    $('riskOut').textContent = risk < 30 ? 'Protect' : risk > 70 ? 'Attack' : 'Balanced';
    $('rainControls').hidden = state.weather === 'dry';
  }

  function setSegmented(id, value) {
    document.querySelectorAll(`#${id} button`).forEach(b =>
      b.classList.toggle('is-active', b.dataset.value === value));
  }

  function readConfig() {
    return {
      circuit: $('circuit').value,
      laps: Number($('laps').value),
      grid: Number($('grid').value),
      carPace: Number($('carPace').value),
      weather: state.weather,
      rainLap: Number($('rainLap').value),
      rainIntensity: Number($('rainIntensity').value),
      trackTemp: Number($('trackTemp').value),
      degradation: Number($('degradation').value),
      pitLossDelta: Number($('pitLossDelta').value),
      safetyCar: Number($('safetyCar').value),
      traffic: Number($('traffic').value),
      risk: Number($('risk').value),
      objective: state.objective,
      simulations: Number($('simulations').value)
    };
  }

  function applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    $('circuit').value = p.circuit;
    applyCircuitDefaults();
    if (p.grid) $('grid').value = p.grid;
    if (p.carPace !== undefined) $('carPace').value = p.carPace;
    if (p.degradation) $('degradation').value = p.degradation; else $('degradation').value = 100;
    if (p.safetyCar) $('safetyCar').value = p.safetyCar;
    if (p.traffic) $('traffic').value = p.traffic;
    if (p.risk !== undefined) $('risk').value = p.risk;
    if (p.rainLap) $('rainLap').value = p.rainLap;
    if (p.rainIntensity) $('rainIntensity').value = p.rainIntensity;
    state.weather = p.weather || 'dry';
    state.objective = p.objective || 'time';
    setSegmented('weatherSeg', state.weather);
    setSegmented('objectiveSeg', state.objective);
    syncOutputs();
    run();
  }

  /* ── Rendering ──────────────────────────────────────────── */
  function renderHero(result) {
    const { config } = result;
    const c = config.circuit;
    $('heroEyebrow').textContent = `${c.gp.toUpperCase()} · ${config.laps} LAPS · GRID P${config.grid}`;
    $('heroSub').textContent =
      `${c.name} (${c.lengthKm.toFixed(3)} km, ${c.corners} corners) — ` +
      (c.overtake > 0.7 ? 'track position is king here, so rejoin quality can outweigh raw tyre pace. '
        : c.deg > 1.15 ? 'high tyre energy makes the degradation cliff the binding constraint. '
        : 'a balanced strategy circuit where pit timing and traffic decide the result. ') +
      `Weather: ${config.weather}. Objective: ${config.objective}.`;
    $('kpiCandidates').textContent = result.candidatesEvaluated.toLocaleString();
    $('kpiSims').textContent = (result.ranked.length * config.simulations).toLocaleString();
    $('kpiPitLoss').textContent = `${(c.pitLoss + config.pitLossDelta).toFixed(1)}s`;
    $('kpiDeg').textContent = `${(c.deg * config.degradation).toFixed(2)}×`;
    $('heroTrackCaption').textContent = `${c.name} · stylised outline, not to scale`;
  }

  function selectedStrategy() {
    return state.result.ranked[state.selected];
  }

  function renderRecommendation() {
    const result = state.result;
    const s = selectedStrategy();
    const isBest = state.selected === 0;
    const runner = result.ranked[1];
    const edge = runner ? runner.stats.mean - result.best.stats.mean : 0;

    $('recoTitle').textContent = isBest ? 'Recommended strategy' : `Inspecting strategy #${state.selected + 1}`;
    $('recoConfidence').textContent = isBest
      ? (edge > 5 ? 'HIGH CONFIDENCE' : edge > 2 ? 'CLEAR CALL' : 'MARGINAL CALL')
      : `${fmtDelta(s.stats.mean - result.best.stats.mean)} VS BEST`;

    $('stintChips').innerHTML = s.stints.map((stint, i) => `
      ${i ? '<span class="stint-arrow" aria-hidden="true">→</span>' : ''}
      <div class="stint-chip">
        <span class="tyre-badge" style="background:${compound(stint.compound).color}">${compound(stint.compound).code}</span>
        <span><strong>${compound(stint.compound).name}</strong>
        <small>L${stint.startLap}–L${stint.endLap} · ${stint.length} laps</small></span>
      </div>`).join('');

    $('stintBar').innerHTML = s.stints.map(stint => `
      <div class="stint-seg" style="flex:${stint.length};background:${compound(stint.compound).color}"
           title="${compound(stint.compound).name}: laps ${stint.startLap}–${stint.endLap}">
        ${compound(stint.compound).code} · ${stint.length}
      </div>`).join('');

    const windows = isBest && s.windows ? s.windows
      : s.pitLaps.map((p, i) => ({ stop: i + 1, targetLap: p, windowStart: p, windowEnd: p }));
    $('pitWindows').innerHTML = windows.map(w => `
      <span class="pit-window">STOP ${w.stop} · target <strong>L${w.targetLap}</strong>
      ${w.windowStart !== w.windowEnd ? `· window L${w.windowStart}–L${w.windowEnd}` : ''}</span>`).join('');

    $('statMean').textContent = fmtTime(s.stats.mean);
    $('statBand').textContent = `${fmtTime(s.stats.p10)} – ${fmtTime(s.stats.p90)}`;
    $('statEdge').textContent = isBest ? `${edge.toFixed(1)}s` : fmtDelta(s.stats.mean - result.best.stats.mean);
    $('statPodium').textContent = fmtPct(s.stats.podiumProb);
    $('statPoints').textContent = fmtPct(s.stats.pointsProb);
    $('statScRate').textContent = fmtPct(s.safetyCarPitRate);
    $('rationale').innerHTML = result.rationale.map(n => `<li>${n}</li>`).join('');
  }

  function verdictFor(s, i, best) {
    if (i === 0) return ['RECOMMENDED', 'verdict verdict-best'];
    const d = s.stats.mean - best.stats.mean;
    if (d < 2) return ['Coin flip', 'verdict'];
    if (s.stops > best.stops) return ['Attack option', 'verdict'];
    if (s.stops < best.stops) return ['Track-position play', 'verdict'];
    return ['Cover option', 'verdict'];
  }

  function renderBoard() {
    const { ranked, best } = state.result;
    $('boardBody').innerHTML = ranked.slice(0, 10).map((s, i) => {
      const [label, cls] = verdictFor(s, i, best);
      const delta = s.stats.mean - best.stats.mean;
      return `<tr data-index="${i}" class="${i === state.selected ? 'is-selected' : ''}" tabindex="0"
                aria-label="Inspect strategy ${i + 1}: ${seqLabel(s)}">
        <td class="mono-cell">${i + 1}</td>
        <td><span class="seq">${s.compounds.map(c =>
          `<i style="background:${compound(c).color}" title="${compound(c).name}">${compound(c).code}</i>`).join('')}</span></td>
        <td class="mono-cell">${s.pitLaps.map(p => 'L' + p).join(' · ')}</td>
        <td class="mono-cell">${fmtTime(s.stats.mean)}</td>
        <td class="mono-cell ${delta < 0.05 ? 'delta-good' : 'delta-bad'}">${i === 0 ? '—' : fmtDelta(delta)}</td>
        <td class="mono-cell">±${s.stats.sd.toFixed(1)}s</td>
        <td class="mono-cell">${fmtPct(s.stats.podiumProb)}</td>
        <td><span class="${cls}">${label}</span></td>
      </tr>`;
    }).join('');
    document.querySelectorAll('#boardBody tr').forEach(row => {
      const pick = () => { state.selected = Number(row.dataset.index); renderRecommendation(); renderBoard(); drawCharts(); };
      row.addEventListener('click', pick);
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });
  }

  function renderIntel() {
    const { intel, config, best } = state.result;
    const cards = [
      ['Undercut power', `${intel.undercutGain >= 0 ? '+' : '−'}${Math.abs(intel.undercutGain).toFixed(1)}s`,
       intel.undercutGain > 1 ? 'accent-green' : 'accent-red',
       `${intel.undercutVerdict}. Fresh-tyre gain across the first 3 laps after stop 1 (L${best.pitLaps[0]}).`],
      ['Extend stint 1 by 4 laps', fmtDelta(intel.extendDelta),
       intel.extendDelta > 0 ? 'accent-red' : 'accent-green',
       intel.extendDelta > 0 ? 'Staying out costs time — the cliff arrives before the traffic clears.'
         : 'Extending pays — clean air is worth more than fresh rubber here.'],
      ['Pit 4 laps early', fmtDelta(intel.earlyDelta),
       intel.earlyDelta > 0 ? 'accent-red' : 'accent-green',
       intel.earlyDelta > 0 ? 'An early stop surrenders track position for pace you do not need yet.'
         : 'Stopping early buys pace and clean air cheaply at this circuit.'],
      ['Safety-car stop value', `−${intel.safetyCarPitSaving.toFixed(1)}s`, 'accent',
       `${fmtPct(intel.safetyCarProb)} chance of a safety car. A stop under it saves this much vs green flag — keep the window flexible.`],
      ['Tyre cliff — stint 1', `Lap ${intel.cliffLap}`, 'accent-red',
       `${compound(best.compounds[0]).name} degradation turns nonlinear around here at ${config.circuit.name}. Pit before the cliff, not after it.`],
      intel.crossoverLap
        ? ['Rain crossover', `Lap ${intel.crossoverLap}`, 'accent',
           'Track wetness crosses the intermediate threshold here. Being one lap late on slicks costs more than the stop itself.']
        : ['Rejoin risk', fmtPct(config.traffic), 'accent',
           `Traffic setting ${fmtPct(config.traffic)} at a circuit with ${(config.circuit.overtake * 100).toFixed(0)}% overtaking difficulty. The window already prices in dirty air.`],
      ['Win probability', fmtPct(best.stats.winProb), 'accent-green',
       `Across ${config.simulations} simulated races vs the rival benchmark from P${config.grid}.`],
      ['Outcome spread', `±${best.stats.sd.toFixed(1)}s`, 'accent',
       `Standard deviation of race time. ${best.stats.sd > 14 ? 'Wide — decide by window and traffic, not a fixed lap.' : 'Tight — the plan is robust to most scenarios.'}`]
    ];
    $('intelGrid').innerHTML = cards.map(([title, value, cls, body]) => `
      <div class="intel-card"><h3>${title}</h3><strong class="${cls}">${value}</strong><p>${body}</p></div>`).join('');
  }

  /* ── Charts ─────────────────────────────────────────────── */
  function setupCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || canvas.parentElement.clientWidth - 40;
    const height = 240;
    canvas.width = width * dpr; canvas.height = height * dpr;
    canvas.style.height = height + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
  }

  function drawPaceChart() {
    const result = state.result;
    const a = selectedStrategy();
    const b = state.selected === 0 ? result.ranked[1] : result.best;
    if (!b) return;
    const cfg = result.config;
    const traceA = E.simulate(a, cfg, { trace: true }).trace;
    const traceB = E.simulate(b, cfg, { trace: true }).trace;
    const { ctx, width, height } = setupCanvas($('paceChart'));
    const pad = { l: 46, r: 12, t: 14, b: 26 };
    const clean = [...traceA, ...traceB].map(t => t.lapTime).filter(t => t < cfg.circuit.baseLap + 9);
    const minY = Math.min(...clean) - 0.6, maxY = Math.max(...clean) + 0.6;
    const x = lap => pad.l + (lap - 1) / (cfg.laps - 1) * (width - pad.l - pad.r);
    const y = t => pad.t + (1 - (t - minY) / (maxY - minY)) * (height - pad.t - pad.b);

    ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.fillStyle = '#6b7486';
    ctx.font = '10px JetBrains Mono, monospace'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const t = minY + (maxY - minY) * i / 4;
      ctx.beginPath(); ctx.moveTo(pad.l, y(t)); ctx.lineTo(width - pad.r, y(t)); ctx.stroke();
      ctx.fillText(t.toFixed(0) + 's', 8, y(t) + 3);
    }
    ctx.fillText('LAP 1', pad.l, height - 8);
    ctx.fillText('LAP ' + cfg.laps, width - pad.r - 38, height - 8);

    const line = (trace, color, widthPx) => {
      ctx.strokeStyle = color; ctx.lineWidth = widthPx; ctx.beginPath();
      let started = false;
      trace.forEach(p => {
        if (p.lapTime > cfg.circuit.baseLap + 9) { started = false; return; }
        if (!started) { ctx.moveTo(x(p.lap), y(p.lapTime)); started = true; }
        else ctx.lineTo(x(p.lap), y(p.lapTime));
      });
      ctx.stroke();
      trace.filter(p => p.pit).forEach(p => {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath(); ctx.arc(x(p.lap), pad.t + 6, 4, 0, Math.PI * 2); ctx.fill();
      });
    };
    line(traceB, '#22d3ee', 1.8);
    line(traceA, '#ff2e4d', 2.6);
    $('paceNote').innerHTML =
      `<span style="color:#ff2e4d">■</span> ${seqLabel(a)} (pit ${a.pitLaps.map(p => 'L' + p).join(', ')}) &nbsp;` +
      `<span style="color:#22d3ee">■</span> ${seqLabel(b)} (pit ${b.pitLaps.map(p => 'L' + p).join(', ')}) &nbsp;` +
      `<span style="color:#fbbf24">●</span> pit lap. Pit-lap spikes are clipped so tyre pace stays readable.`;
  }

  function drawDistChart() {
    const s = selectedStrategy();
    const { ctx, width, height } = setupCanvas($('distChart'));
    const pad = { l: 14, r: 14, t: 16, b: 30 };
    const times = s.times;
    const min = Math.min(...times), max = Math.max(...times);
    const bins = new Array(28).fill(0);
    times.forEach(t => { bins[Math.min(27, Math.floor((t - min) / (max - min || 1) * 28))]++; });
    const peak = Math.max(...bins);
    const bw = (width - pad.l - pad.r) / bins.length;
    bins.forEach((count, i) => {
      const h = count / peak * (height - pad.t - pad.b);
      const grad = ctx.createLinearGradient(0, height - pad.b - h, 0, height - pad.b);
      grad.addColorStop(0, '#ff2e4d'); grad.addColorStop(1, 'rgba(255,46,77,.25)');
      ctx.fillStyle = grad;
      ctx.fillRect(pad.l + i * bw + 1, height - pad.b - h, bw - 2, h);
    });
    const marker = (value, color, label) => {
      const mx = pad.l + (value - min) / (max - min || 1) * (width - pad.l - pad.r);
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(mx, pad.t); ctx.lineTo(mx, height - pad.b); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = color; ctx.font = '700 10px JetBrains Mono, monospace';
      ctx.fillText(label, Math.min(mx + 4, width - 52), pad.t + 4);
    };
    marker(s.stats.p10, '#2dd4bf', 'P10');
    marker(s.stats.mean, '#ffffff', 'MEAN');
    marker(s.stats.p90, '#fbbf24', 'P90');
    ctx.fillStyle = '#6b7486'; ctx.font = '10px JetBrains Mono, monospace';
    ctx.fillText(fmtTime(min), pad.l, height - 10);
    const maxLabel = fmtTime(max);
    ctx.fillText(maxLabel, width - pad.r - ctx.measureText(maxLabel).width, height - 10);
    $('distNote').textContent =
      `${times.length} simulated races for ${seqLabel(s)}. The left tail is your safety-car / clean-air upside; the right tail is traffic, slow stops and weather pain.`;
  }

  function drawCharts() { drawPaceChart(); drawDistChart(); }

  /* ── Playback ───────────────────────────────────────────── */
  function buildField() {
    const result = state.result;
    state.field = E.simulateField(readConfig(), result.best);
    state.lapFloat = 1;
    $('lapSlider').max = result.config.laps;
    $('lapSlider').value = 1;
    const dots = $('raceDots');
    dots.innerHTML = state.field.cars.map((car, i) => `
      <g data-car="${i}">
        <circle r="${car.isUser ? 8 : 5.5}" fill="${car.isUser ? '#ff2e4d' : 'rgba(255,255,255,.75)'}"
                stroke="#0a0c10" stroke-width="2"/>
        ${car.isUser ? '<text y="-13" text-anchor="middle" fill="#fff" font-size="10" font-weight="800" font-family="Inter,sans-serif">YOU</text>' : ''}
      </g>`).join('');
    const user = state.field.cars.find(c => c.isUser);
    const finalOrder = [...state.field.cars].sort((a, b) => a.total - b.total);
    const finish = finalOrder.findIndex(c => c.isUser) + 1;
    $('playbackNote').textContent =
      `Deterministic field run: rivals on varied plausible plans. You start P${result.config.grid} and finish P${finish} on the recommended strategy (${seqLabel(result.best)}). Press play or scrub the lap slider.`;
    renderPlayback();
  }

  function cumulativeAt(car, lapFloat) {
    const lap = Math.floor(lapFloat);
    const frac = lapFloat - lap;
    const trace = car.trace;
    if (lap >= trace.length) return trace[trace.length - 1].cumulative;
    const base = lap <= 1 ? 0 : trace[lap - 2].cumulative;
    return base + trace[lap - 1].lapTime * frac;
  }

  function renderPlayback() {
    if (!state.field) return;
    const lapFloat = state.lapFloat;
    const lap = Math.min(state.result.config.laps, Math.max(1, Math.floor(lapFloat)));
    $('lapOut').textContent = `LAP ${lap} / ${state.result.config.laps}`;
    if (document.activeElement !== $('lapSlider')) $('lapSlider').value = lapFloat;

    const rows = state.field.cars.map((car, i) => ({
      car, i, cumulative: cumulativeAt(car, lapFloat)
    })).sort((a, b) => a.cumulative - b.cumulative);
    const leader = rows[0].cumulative;

    $('towerBody').innerHTML = rows.map((row, pos) => {
      const traceLap = row.car.trace[lap - 1];
      const stops = row.car.trace.slice(0, lap).filter(t => t.pit).length;
      const gap = pos === 0 ? 'LEADER' : `+${(row.cumulative - leader).toFixed(1)}`;
      return `<tr class="${row.car.isUser ? 'is-user' : ''}">
        <td>${pos + 1}</td><td>${row.car.id}</td><td>${gap}</td>
        <td><span class="tyre-mini" style="background:${compound(traceLap.compound).color}">${compound(traceLap.compound).code}</span></td>
        <td>${traceLap.tyreAge}L</td>
        <td>${stops}${traceLap.pit ? ' <span class="pit-flag">PIT</span>' : ''}</td>
      </tr>`;
    }).join('');

    const path = $('racePath');
    if (typeof path.getTotalLength !== 'function') return; // very old browser: tower still works
    const length = path.getTotalLength();
    const baseLap = state.result.config.circuit.baseLap;
    rows.forEach(row => {
      const gap = row.cumulative - leader;
      let progress = (lapFloat - gap / baseLap - (row.car.grid - 1) * 0.0035) % 1;
      if (progress < 0) progress += 1;
      const point = path.getPointAtLength(progress * length);
      const g = document.querySelector(`#raceDots g[data-car="${row.i}"]`);
      if (g) g.setAttribute('transform', `translate(${point.x.toFixed(1)} ${point.y.toFixed(1)})`);
    });
  }

  function animatePlayback(timestamp) {
    if (!state.playing) return;
    if (state.lastFrame) {
      const dt = (timestamp - state.lastFrame) / 1000;
      state.lapFloat += dt * 1.5 * Number($('speedSel').value);
      if (state.lapFloat >= state.result.config.laps) {
        state.lapFloat = state.result.config.laps;
        setPlaying(false);
      }
      renderPlayback();
    }
    state.lastFrame = timestamp;
    if (state.playing) requestAnimationFrame(animatePlayback);
  }

  function setPlaying(playing) {
    state.playing = playing;
    state.lastFrame = null;
    $('playBtn').textContent = playing ? '❚❚ Pause' : '▶ Play';
    if (playing) {
      if (state.lapFloat >= state.result.config.laps) state.lapFloat = 1;
      requestAnimationFrame(animatePlayback);
    }
  }

  /* ── Strategy lab ───────────────────────────────────────── */
  function customRow(compoundId, endLap, isLast) {
    const options = Object.values(COMPOUNDS).map(c =>
      `<option value="${c.id}" ${c.id === compoundId ? 'selected' : ''}>${c.name}</option>`).join('');
    return `<div class="custom-row">
      <span class="stint-label">STINT</span>
      <select class="custom-compound" aria-label="Stint compound">${options}</select>
      <input class="custom-end" type="number" min="2" max="90" value="${endLap}"
             ${isLast ? 'disabled title="Final stint ends at the chequered flag"' : ''} aria-label="Stint end lap">
      <button type="button" class="remove-stint" aria-label="Remove stint">✕</button>
    </div>`;
  }

  function resetCustomFromBest() {
    const best = state.result.best;
    $('customStints').innerHTML = best.stints.map((s, i) =>
      customRow(s.compound, s.endLap, i === best.stints.length - 1)).join('');
    wireCustomRows();
    $('customVerdict').textContent = '';
  }

  function wireCustomRows() {
    document.querySelectorAll('.custom-row').forEach((row, i, rows) => {
      row.querySelector('.stint-label').textContent = `STINT ${i + 1}`;
      row.querySelector('.remove-stint').onclick = () => {
        if (rows.length <= 1) { toast('A strategy needs at least one stint.'); return; }
        row.remove();
        const remaining = document.querySelectorAll('.custom-row');
        remaining.forEach((r, j) => {
          r.querySelector('.stint-label').textContent = `STINT ${j + 1}`;
          const end = r.querySelector('.custom-end');
          const isLast = j === remaining.length - 1;
          end.disabled = isLast;
          if (isLast) end.value = state.result.config.laps;
        });
      };
    });
  }

  function evaluateCustom() {
    const rows = [...document.querySelectorAll('.custom-row')];
    if (!rows.length || !state.result) { toast('Run the optimiser first.'); return; }
    const compounds = rows.map(r => r.querySelector('.custom-compound').value);
    const ends = rows.map(r => Number(r.querySelector('.custom-end').value));
    const laps = state.result.config.laps;
    ends[ends.length - 1] = laps;
    for (let i = 0; i < ends.length; i++) {
      const start = i === 0 ? 1 : ends[i - 1] + 1;
      if (ends[i] < start + 2 || ends[i] > laps) {
        toast(`Stint ${i + 1} needs at least 3 laps and must end by lap ${laps}.`);
        return;
      }
    }
    if (state.weather === 'dry' && new Set(compounds).size < 2) {
      toast('Dry-race rule: use at least two different compounds.');
      return;
    }
    const pitLaps = ends.slice(0, -1);
    const mine = E.evaluateCustom(readConfig(), compounds, pitLaps);
    const delta = mine.stats.mean - state.result.best.stats.mean;
    $('customVerdict').textContent =
      `Your plan: ${fmtTime(mine.stats.mean)} expected · ${fmtDelta(delta)} vs recommended · podium ${fmtPct(mine.stats.podiumProb)}` +
      (delta < -0.5 ? ' — you beat the optimiser. Screenshot it.' : delta < 2 ? ' — effectively a coin flip.' : '');
  }

  /* ── Export ─────────────────────────────────────────────── */
  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 800);
  }

  function exportJson() {
    if (!state.result) return;
    const { config, best, ranked, intel, rationale, candidatesEvaluated } = state.result;
    download('apex-strategy.json', JSON.stringify({
      generatedAt: new Date().toISOString(),
      disclaimer: 'Illustrative demo calibration — not official or fitted data.',
      config: { ...config, circuit: config.circuit.id },
      candidatesEvaluated,
      recommended: { compounds: best.compounds, pitLaps: best.pitLaps, windows: best.windows, stats: best.stats },
      alternatives: ranked.slice(1, 6).map(s => ({ compounds: s.compounds, pitLaps: s.pitLaps, stats: s.stats })),
      intel, rationale
    }, null, 2), 'application/json');
    toast('Strategy JSON downloaded.');
  }

  function downloadCsv() {
    if (!state.result) return;
    const s = selectedStrategy();
    const trace = E.simulate(s, state.result.config, { trace: true }).trace;
    const csv = ['lap,lap_time_s,cumulative_s,compound,tyre_age,wetness,pit']
      .concat(trace.map(t => [t.lap, t.lapTime.toFixed(3), t.cumulative.toFixed(3), t.compound, t.tyreAge, t.wetness.toFixed(3), t.pit ? 1 : 0].join(',')))
      .join('\n');
    download('apex-lap-trace.csv', csv, 'text/csv');
    toast('Lap trace CSV downloaded.');
  }

  async function copySummary() {
    if (!state.result) return;
    const { config, best } = state.result;
    const text =
      `APEX STRATEGY — ${config.circuit.gp}, ${config.laps} laps, P${config.grid}, ${config.weather}\n` +
      `Plan: ${seqLabel(best)} · stops ${best.windows.map(w => `L${w.targetLap} (window L${w.windowStart}–L${w.windowEnd})`).join(', ')}\n` +
      `Expected ${fmtTime(best.stats.mean)} · podium ${fmtPct(best.stats.podiumProb)} · points ${fmtPct(best.stats.pointsProb)}\n` +
      state.result.rationale[0];
    try {
      await navigator.clipboard.writeText(text);
      toast('Pit-wall summary copied.');
    } catch {
      toast('Clipboard unavailable in this browser context.');
    }
  }

  /* ── Run ────────────────────────────────────────────────── */
  function run() {
    const btn = $('runBtn');
    btn.classList.add('is-running');
    btn.querySelector('span').textContent = 'Simulating thousands of races…';
    $('engineStatus').textContent = 'Optimiser running';
    setTimeout(() => {
      const started = performance.now();
      state.result = E.optimise(readConfig());
      state.selected = 0;
      renderHero(state.result);
      renderRecommendation();
      renderBoard();
      renderIntel();
      drawCharts();
      resetCustomFromBest();
      buildField();
      const ms = Math.round(performance.now() - started);
      $('engineStatus').textContent =
        `${state.result.candidatesEvaluated.toLocaleString()} strategies · ${(state.result.ranked.length * state.result.config.simulations).toLocaleString()} races · ${ms} ms`;
      btn.classList.remove('is-running');
      btn.querySelector('span').textContent = 'Evaluate every strategy';
    }, 30);
  }

  function scheduleRun() {
    syncOutputs();
    clearTimeout(state.runTimer);
    state.runTimer = setTimeout(run, 420);
  }

  /* ── Wire up ────────────────────────────────────────────── */
  populateCircuits();
  applyCircuitDefaults();

  $('circuit').addEventListener('change', () => { applyCircuitDefaults(); scheduleRun(); });
  ['laps', 'grid', 'carPace', 'rainLap', 'rainIntensity', 'trackTemp', 'degradation',
   'pitLossDelta', 'safetyCar', 'traffic', 'risk', 'simulations']
    .forEach(id => $(id).addEventListener('input', scheduleRun));

  document.querySelectorAll('#weatherSeg button').forEach(b =>
    b.addEventListener('click', () => { state.weather = b.dataset.value; setSegmented('weatherSeg', state.weather); scheduleRun(); }));
  document.querySelectorAll('#objectiveSeg button').forEach(b =>
    b.addEventListener('click', () => { state.objective = b.dataset.value; setSegmented('objectiveSeg', state.objective); scheduleRun(); }));
  document.querySelectorAll('.preset').forEach(b =>
    b.addEventListener('click', () => applyPreset(b.dataset.preset)));

  $('runBtn').addEventListener('click', run);
  $('runTopBtn').addEventListener('click', () => { run(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('methodBtn').addEventListener('click', () => $('methodDialog').showModal());
  $('exportJsonBtn').addEventListener('click', exportJson);
  $('downloadCsvBtn').addEventListener('click', downloadCsv);
  $('copySummaryBtn').addEventListener('click', copySummary);
  $('printBtn').addEventListener('click', () => window.print());
  $('playBtn').addEventListener('click', () => setPlaying(!state.playing));
  $('lapSlider').addEventListener('input', e => { state.lapFloat = Number(e.target.value); renderPlayback(); });
  $('addStintBtn').addEventListener('click', () => {
    const rows = document.querySelectorAll('.custom-row');
    if (!rows.length || !state.result) { toast('Run the optimiser first.'); return; }
    if (rows.length >= 5) { toast('Five stints is plenty of chaos.'); return; }
    const laps = state.result.config.laps;
    const prevEnd = rows.length > 1 ? Number(rows[rows.length - 2].querySelector('.custom-end').value) : 0;
    rows[rows.length - 1].querySelector('.custom-end').disabled = false;
    rows[rows.length - 1].querySelector('.custom-end').value = Math.min(laps - 4, prevEnd + Math.round(laps / (rows.length + 1)));
    $('customStints').insertAdjacentHTML('beforeend', customRow('medium', laps, true));
    wireCustomRows();
  });
  $('evalCustomBtn').addEventListener('click', evaluateCustom);

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.result) drawCharts(); }, 180);
  });

  run();
})();
