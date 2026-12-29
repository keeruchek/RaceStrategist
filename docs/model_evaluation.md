# Model evaluation

## Splitting
Split by complete event/weekend or season. Do not randomly split laps from one race between train and test because this leaks race context.

## Metrics
- Lap time: MAE and RMSE, stratified by compound, circuit and tyre age.
- Degradation: error in predicted pace delta by stint age.
- Pit loss: MAE and calibration of loss distributions.
- Strategy: retrospective strategy regret, expected-time error, recommendation stability and scenario calibration.

## Baselines
Compare against compound/stint median pace, linear degradation and simple fixed-window strategies.

## Leakage checks
Do not use future weather, future laps, eventual race position, actual future pit events or post-race data when simulating a decision at an earlier lap.

## Uncertainty
Use residual distributions or probabilistic models for lap pace, rain, safety-car and traffic scenarios. Report intervals and assumptions.
