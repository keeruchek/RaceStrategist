'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

global.STRATEGIST_DATA = require('../assets/js/data.js');
const engine = require('../assets/js/engine.js');

test('optimiser returns a legal dry strategy with pit windows', () => {
  const result = engine.optimise({ circuit: 'silverstone', simulations: 80 });
  assert.ok(result.candidatesEvaluated > 1000);
  assert.ok(new Set(result.best.compounds).size >= 2, 'dry race needs two compounds');
  assert.equal(result.best.pitLaps.length, result.best.compounds.length - 1);
  assert.equal(result.best.windows.length, result.best.pitLaps.length);
  for (const w of result.best.windows) {
    assert.ok(w.windowStart <= w.targetLap && w.targetLap <= w.windowEnd);
  }
  assert.ok(result.best.stats.p10 <= result.best.stats.mean);
  assert.ok(result.best.stats.mean <= result.best.stats.p90 + 30);
});

test('Monte Carlo is reproducible with the same seed', () => {
  const a = engine.optimise({ circuit: 'monza', simulations: 60, seed: 42 });
  const b = engine.optimise({ circuit: 'monza', simulations: 60, seed: 42 });
  assert.deepEqual(a.best.compounds, b.best.compounds);
  assert.deepEqual(a.best.pitLaps, b.best.pitLaps);
  assert.equal(a.best.stats.mean, b.best.stats.mean);
});

test('mixed weather recommends a wet-weather compound', () => {
  const result = engine.optimise({
    circuit: 'spa', weather: 'mixed', rainLap: 16, rainIntensity: 75, simulations: 80
  });
  assert.ok(
    result.best.compounds.includes('intermediate') || result.best.compounds.includes('wet'),
    `expected intermediate/wet in ${result.best.compounds}`
  );
  assert.ok(result.intel.crossoverLap >= 16);
});

test('simulation trace covers every lap and pit loss lands once per stop', () => {
  const cfg = engine.normalizeConfig({ circuit: 'bahrain' });
  const result = engine.simulate(
    { compounds: ['soft', 'medium', 'hard'], pitLaps: [14, 34] }, cfg, { trace: true }
  );
  assert.equal(result.trace.length, cfg.laps);
  assert.equal(result.trace.filter(t => t.pit).length, 2);
  assert.equal(result.actualPits.length, 2);
  assert.ok(result.pitTimeLost > cfg.circuit.pitLoss * 2);
});

test('field simulation has 20 cars including the user', () => {
  const field = engine.simulateField(
    { circuit: 'singapore', grid: 5 },
    { compounds: ['medium', 'hard'], pitLaps: [30] }
  );
  assert.equal(field.cars.length, 20);
  assert.equal(field.cars.filter(c => c.isUser).length, 1);
  assert.equal(field.cars.find(c => c.isUser).grid, 5);
  for (const car of field.cars) assert.equal(car.trace.length, field.config.laps);
});

test('custom strategy evaluation returns a distribution', () => {
  const mine = engine.evaluateCustom(
    { circuit: 'silverstone', simulations: 60 }, ['hard', 'medium'], [32]
  );
  assert.ok(mine.stats.mean > 0);
  assert.equal(mine.trace.length, 52);
  assert.equal(mine.strategy.stints.length, 2);
});
