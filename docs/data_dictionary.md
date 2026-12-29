# Data dictionary

| Field | Meaning | Unit |
|---|---|---|
| season/event/session | Event identity | categorical |
| driver_number/code | Driver identity | string |
| lap_number | Lap index | integer |
| lap_time_seconds | Lap duration | seconds |
| sector_1/2/3_seconds | Sector durations | seconds |
| compound | Normalized tyre compound | category |
| tyre_age_laps | Age of tyre set | laps; observed or inferred |
| stint_number | Stint index | integer |
| pit_in/pit_out | Pit transition flags | boolean |
| stationary_time_seconds | Stationary pit time | seconds |
| pit_lane_loss_seconds | Defined pit loss metric | seconds |
| air_temp_c/track_temp_c | Temperature | Celsius |
| precipitation_mm | Precipitation | mm |
| humidity_pct | Relative humidity | percent |
| wind_speed_kmh | Wind speed | km/h |
| track_status/safety_car | Race-control state | category/boolean |
| position/gap | Race position and gap | integer/seconds |
| source/retrieved_at | Provenance | required |
| quality_flags | Missing/outlier/inferred flags | list |

Maintain source-specific raw tables and normalized tables separately. Keep units and timestamps explicit.
