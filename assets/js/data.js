/*
 * APEX Strategist parameter pack.
 *
 * These are transparent, illustrative calibration values for an interactive
 * research/demo simulator — not official timing, tyre, or team data.
 * Replace them with fitted parameters (and provenance) when training on
 * FastF1/OpenF1 exports.
 */
(function (global) {
  'use strict';

  const COMPOUNDS = {
    soft: {
      id: 'soft', code: 'S', name: 'Soft', color: '#ff2e4d',
      offset: -0.68, degradation: 0.058, cliffAge: 15, cliffRate: 0.0048,
      warmup: 0.55, tempSensitivity: 1.25, wetPenalty: 15.5, maxLife: 27
    },
    medium: {
      id: 'medium', code: 'M', name: 'Medium', color: '#ffd60a',
      offset: 0, degradation: 0.039, cliffAge: 22, cliffRate: 0.0032,
      warmup: 0.85, tempSensitivity: 1.0, wetPenalty: 13.5, maxLife: 38
    },
    hard: {
      id: 'hard', code: 'H', name: 'Hard', color: '#f4f6f8',
      offset: 0.58, degradation: 0.027, cliffAge: 30, cliffRate: 0.0021,
      warmup: 1.25, tempSensitivity: 0.82, wetPenalty: 12.5, maxLife: 50
    },
    intermediate: {
      id: 'intermediate', code: 'I', name: 'Intermediate', color: '#00c853',
      offset: 2.35, degradation: 0.045, cliffAge: 24, cliffRate: 0.0035,
      warmup: 0.35, tempSensitivity: 0.65, wetPenalty: 0, maxLife: 40
    },
    wet: {
      id: 'wet', code: 'W', name: 'Wet', color: '#2979ff',
      offset: 5.1, degradation: 0.036, cliffAge: 28, cliffRate: 0.0025,
      warmup: 0.25, tempSensitivity: 0.5, wetPenalty: 0, maxLife: 45
    }
  };

  // baseLap: representative clean-air medium-tyre lap (seconds)
  // pitLoss: green-flag time loss vs staying out (seconds)
  // deg: circuit tyre-energy multiplier; overtake: 0 easy → 1 very hard
  const CIRCUITS = [
    { id:'bahrain', name:'Bahrain', gp:'Bahrain Grand Prix', country:'Sakhir', laps:57, baseLap:94.6, pitLoss:23.5, deg:1.28, overtake:0.38, safetyCar:0.34, fuelEffect:0.058, trackTemp:34, rainRisk:0.03, corners:15, lengthKm:5.412, shape:0 },
    { id:'jeddah', name:'Jeddah', gp:'Saudi Arabian Grand Prix', country:'Jeddah Corniche', laps:50, baseLap:91.8, pitLoss:20.5, deg:0.82, overtake:0.42, safetyCar:0.58, fuelEffect:0.052, trackTemp:31, rainRisk:0.02, corners:27, lengthKm:6.174, shape:1 },
    { id:'melbourne', name:'Melbourne', gp:'Australian Grand Prix', country:'Albert Park', laps:58, baseLap:80.4, pitLoss:21.5, deg:0.94, overtake:0.55, safetyCar:0.52, fuelEffect:0.047, trackTemp:29, rainRisk:0.18, corners:14, lengthKm:5.278, shape:2 },
    { id:'suzuka', name:'Suzuka', gp:'Japanese Grand Prix', country:'Suzuka', laps:53, baseLap:92.7, pitLoss:23.0, deg:1.18, overtake:0.62, safetyCar:0.36, fuelEffect:0.056, trackTemp:27, rainRisk:0.28, corners:18, lengthKm:5.807, shape:3 },
    { id:'miami', name:'Miami', gp:'Miami Grand Prix', country:'Miami International Autodrome', laps:57, baseLap:91.2, pitLoss:22.0, deg:1.02, overtake:0.48, safetyCar:0.42, fuelEffect:0.054, trackTemp:38, rainRisk:0.22, corners:19, lengthKm:5.412, shape:1 },
    { id:'monaco', name:'Monaco', gp:'Monaco Grand Prix', country:'Monte Carlo', laps:78, baseLap:74.8, pitLoss:19.5, deg:0.62, overtake:0.97, safetyCar:0.46, fuelEffect:0.038, trackTemp:30, rainRisk:0.16, corners:19, lengthKm:3.337, shape:2 },
    { id:'barcelona', name:'Barcelona', gp:'Spanish Grand Prix', country:'Circuit de Barcelona-Catalunya', laps:66, baseLap:79.6, pitLoss:22.5, deg:1.22, overtake:0.58, safetyCar:0.30, fuelEffect:0.047, trackTemp:36, rainRisk:0.12, corners:14, lengthKm:4.657, shape:0 },
    { id:'silverstone', name:'Silverstone', gp:'British Grand Prix', country:'Silverstone', laps:52, baseLap:90.9, pitLoss:21.0, deg:1.24, overtake:0.44, safetyCar:0.38, fuelEffect:0.056, trackTemp:24, rainRisk:0.34, corners:18, lengthKm:5.891, shape:3 },
    { id:'spa', name:'Spa-Francorchamps', gp:'Belgian Grand Prix', country:'Spa', laps:44, baseLap:107.4, pitLoss:21.5, deg:0.96, overtake:0.36, safetyCar:0.44, fuelEffect:0.064, trackTemp:22, rainRisk:0.46, corners:19, lengthKm:7.004, shape:1 },
    { id:'monza', name:'Monza', gp:'Italian Grand Prix', country:'Monza', laps:53, baseLap:82.6, pitLoss:24.0, deg:0.78, overtake:0.34, safetyCar:0.32, fuelEffect:0.050, trackTemp:33, rainRisk:0.14, corners:11, lengthKm:5.793, shape:0 },
    { id:'singapore', name:'Singapore', gp:'Singapore Grand Prix', country:'Marina Bay', laps:62, baseLap:96.8, pitLoss:28.5, deg:0.88, overtake:0.78, safetyCar:0.72, fuelEffect:0.052, trackTemp:34, rainRisk:0.30, corners:19, lengthKm:4.940, shape:2 },
    { id:'austin', name:'Austin', gp:'United States Grand Prix', country:'Circuit of the Americas', laps:56, baseLap:97.3, pitLoss:22.5, deg:1.14, overtake:0.40, safetyCar:0.42, fuelEffect:0.058, trackTemp:35, rainRisk:0.18, corners:20, lengthKm:5.513, shape:3 },
    { id:'mexico', name:'Mexico City', gp:'Mexico City Grand Prix', country:'Autódromo Hermanos Rodríguez', laps:71, baseLap:79.8, pitLoss:22.0, deg:0.74, overtake:0.50, safetyCar:0.38, fuelEffect:0.044, trackTemp:31, rainRisk:0.16, corners:17, lengthKm:4.304, shape:1 },
    { id:'interlagos', name:'Interlagos', gp:'São Paulo Grand Prix', country:'Interlagos', laps:71, baseLap:72.4, pitLoss:21.0, deg:1.08, overtake:0.38, safetyCar:0.56, fuelEffect:0.043, trackTemp:32, rainRisk:0.38, corners:15, lengthKm:4.309, shape:2 },
    { id:'las-vegas', name:'Las Vegas', gp:'Las Vegas Grand Prix', country:'Las Vegas Strip', laps:50, baseLap:96.4, pitLoss:21.5, deg:0.72, overtake:0.36, safetyCar:0.40, fuelEffect:0.056, trackTemp:18, rainRisk:0.04, corners:17, lengthKm:6.201, shape:0 },
    { id:'abu-dhabi', name:'Abu Dhabi', gp:'Abu Dhabi Grand Prix', country:'Yas Marina', laps:58, baseLap:87.9, pitLoss:21.0, deg:0.92, overtake:0.52, safetyCar:0.28, fuelEffect:0.052, trackTemp:33, rainRisk:0.02, corners:16, lengthKm:5.281, shape:3 }
  ];

  const PRESETS = {
    monaco: { circuit:'monaco', grid:3, carPace:-0.15, weather:'dry', risk:35, traffic:55, objective:'position' },
    silverstone: { circuit:'silverstone', grid:6, carPace:0.05, weather:'dry', degradation:125, risk:55, traffic:45, objective:'time' },
    spa: { circuit:'spa', grid:8, carPace:0.10, weather:'mixed', rainLap:18, rainIntensity:65, risk:70, traffic:40, objective:'position' },
    singapore: { circuit:'singapore', grid:5, carPace:-0.05, weather:'dry', safetyCar:80, risk:45, traffic:65, objective:'points' }
  };

  const data = { COMPOUNDS, CIRCUITS, PRESETS };
  global.STRATEGIST_DATA = data;
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
})(typeof window !== 'undefined' ? window : globalThis);
