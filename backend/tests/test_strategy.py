"""Core strategy tests — pure stdlib, no FastAPI/Pydantic import.

Run from backend/ with either:
    python3 -m unittest discover -s tests -v
    pytest tests/            (if pytest is installed)
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.optimization.optimizer import (  # noqa: E402
    StrategyInput, generate_candidates, is_legal, recommend_strategy,
)
from app.simulation.parameters import COMPOUNDS, get_circuit  # noqa: E402
from app.simulation.race_simulator import (  # noqa: E402
    RaceContext, Scenario, StrategyPlan, degradation_s, simulate_strategy,
    wetness_at_lap,
)


def ctx(circuit="Silverstone", laps=None, rain="dry", **kw):
    c = get_circuit(circuit)
    return RaceContext(c, laps or c.default_laps, rain_scenario=rain, **kw)


class TestSimulator(unittest.TestCase):
    def test_pit_loss_is_charged(self):
        plan = StrategyPlan.from_pit_laps(("medium", "hard"), (26,), 52)
        cheap = simulate_strategy(plan, ctx(pit_loss_override_s=10.0))
        dear = simulate_strategy(plan, ctx(pit_loss_override_s=30.0))
        self.assertAlmostEqual(dear.total_time_s - cheap.total_time_s, 20.0, places=6)

    def test_safety_car_pit_is_cheaper(self):
        plan = StrategyPlan.from_pit_laps(("medium", "hard"), (26,), 52)
        green = simulate_strategy(plan, ctx())
        sc = simulate_strategy(plan, ctx(), Scenario(
            safety_car_laps=frozenset(range(26, 30))))
        # Same plan, but the SC version also runs neutralised laps, so
        # compare the pit lap itself: loss under SC is 45% of green.
        self.assertTrue(sc.pitted_under_safety_car)
        self.assertLess(sc.lap_times_s[25] - 90.0 * 1.38,
                        green.lap_times_s[25] - 90.0)

    def test_degradation_cliff_accelerates(self):
        soft, circuit = COMPOUNDS["soft"], get_circuit("Silverstone")
        early = degradation_s(soft, 10, circuit) - degradation_s(soft, 5, circuit)
        late = degradation_s(soft, 28, circuit) - degradation_s(soft, 23, circuit)
        self.assertGreater(late, early * 1.5)

    def test_fuel_burnoff_speeds_car_up(self):
        # Same compound/age early vs late: compare lap 2 vs a fresh-tyre
        # lap near the end of a long first stint is confounded by wear, so
        # use two identical-age laps via a late stop.
        plan = StrategyPlan.from_pit_laps(("hard", "medium"), (40,), 52)
        result = simulate_strategy(plan, ctx(traffic_level=0.0))
        # Lap 42 (medium, age 1, low fuel) vs lap 2 (hard, age 1, full fuel):
        # medium is 0.4s faster on compound, fuel adds a further gain.
        self.assertLess(result.lap_times_s[41], result.lap_times_s[1] - 0.4)

    def test_wetness_profiles(self):
        self.assertEqual(wetness_at_lap(20, 52, "dry"), 0.0)
        self.assertGreater(wetness_at_lap(10, 52, "wet"), 0.5)
        self.assertLess(wetness_at_lap(5, 52, "variable"), 0.1)
        self.assertGreater(wetness_at_lap(28, 52, "variable"), 0.4)
        self.assertLess(wetness_at_lap(51, 52, "variable"), 0.15)

    def test_slicks_are_hopeless_in_the_wet(self):
        slicks = StrategyPlan.from_pit_laps(("medium", "hard"), (22,), 44)
        inters = StrategyPlan.from_pit_laps(
            ("intermediate", "intermediate"), (22,), 44)
        wet_ctx = ctx("Spa", rain="wet")
        self.assertGreater(
            simulate_strategy(slicks, wet_ctx).total_time_s,
            simulate_strategy(inters, wet_ctx).total_time_s + 60)


class TestCandidateLegality(unittest.TestCase):
    def test_dry_candidates_legal(self):
        for plan in generate_candidates(ctx()):
            self.assertTrue(is_legal(plan, 52, "dry"))
            self.assertGreaterEqual(len(set(plan.compounds)), 2)
            self.assertTrue(1 <= plan.stops <= 3)
            self.assertFalse(any(COMPOUNDS[c].is_wet_compound
                                 for c in plan.compounds))

    def test_wet_candidates_use_wet_compounds(self):
        for plan in generate_candidates(ctx("Spa", rain="wet")):
            self.assertTrue(all(COMPOUNDS[c].is_wet_compound
                                for c in plan.compounds))

    def test_mixed_candidates_cross_over(self):
        for plan in generate_candidates(ctx(rain="variable")):
            kinds = {COMPOUNDS[c].is_wet_compound for c in plan.compounds}
            self.assertEqual(kinds, {True, False})

    def test_illegal_plans_rejected(self):
        one_compound = StrategyPlan.from_pit_laps(("medium", "medium"), (26,), 52)
        self.assertFalse(is_legal(one_compound, 52, "dry"))
        zero_stop = StrategyPlan.from_pit_laps(("medium",), (), 52)
        self.assertFalse(is_legal(zero_stop, 52, "dry"))


class TestRecommend(unittest.TestCase):
    def recommend(self, **kw):
        kw.setdefault("simulations", 80)
        return recommend_strategy(StrategyInput(**kw))

    def test_response_structure(self):
        r = self.recommend(circuit="Silverstone")
        self.assertEqual(r["status"], "ok")
        self.assertIn("illustrative", r["calibration"].lower())
        rec = r["recommended"]
        self.assertEqual(rec["stints"][0]["start_lap"], 1)
        self.assertEqual(rec["stints"][-1]["end_lap"], 52)
        self.assertEqual(len(r["lap_times_seconds"]), 52)
        self.assertGreater(r["candidates_evaluated"], 50)
        self.assertTrue(r["alternatives"])
        self.assertTrue(r["rationale"])
        for window in r["pit_windows"]:
            self.assertLessEqual(window["window_start_lap"], window["planned_lap"])
            self.assertGreaterEqual(window["window_end_lap"], window["planned_lap"])
        for indicator in r["undercut_overcut"]:
            self.assertIn(indicator["undercut_rating"],
                          ("weak", "moderate", "strong"))

    def test_alternatives_are_distinct_and_slower(self):
        r = self.recommend(circuit="Monza")
        labels = [a["label"] for a in r["alternatives"]]
        self.assertNotIn(r["recommended"]["label"], labels)
        self.assertEqual(len(labels), len(set(labels)))
        for alt in r["alternatives"]:
            self.assertGreaterEqual(alt["delta_to_best_seconds"], 0)

    def test_seeded_monte_carlo_is_deterministic(self):
        a = self.recommend(circuit="Bahrain", seed=7)
        b = self.recommend(circuit="Bahrain", seed=7)
        self.assertEqual(a["recommended"], b["recommended"])
        self.assertEqual(a["estimated_race_time_seconds"],
                         b["estimated_race_time_seconds"])

    def test_monaco_is_one_stop_bahrain_is_not(self):
        # Track position + low wear vs. the most abrasive circuit.
        self.assertEqual(self.recommend(circuit="Monaco")["recommended"]["stops"], 1)
        self.assertGreaterEqual(
            self.recommend(circuit="Bahrain")["recommended"]["stops"], 2)

    def test_wet_race_recommends_wet_compounds(self):
        r = self.recommend(circuit="Suzuka", rain_scenario="wet")
        self.assertTrue(all(COMPOUNDS[s["compound"]].is_wet_compound
                            for s in r["recommended"]["stints"]))

    def test_circuit_aliases_and_default_laps(self):
        r = self.recommend(circuit="Spa-Francorchamps")
        self.assertEqual(r["circuit"]["id"], "spa")
        self.assertEqual(r["circuit"]["race_laps"], 44)

    def test_unknown_circuit_and_bad_laps_raise(self):
        with self.assertRaises(KeyError):
            self.recommend(circuit="Narnia")
        with self.assertRaises(ValueError):
            self.recommend(circuit="Monza", race_laps=5)

    def test_risk_aversion_is_accepted(self):
        r = self.recommend(circuit="Singapore", risk_aversion=1.0)
        self.assertEqual(r["inputs"]["risk_aversion"], 1.0)
        self.assertGreater(r["uncertainty_seconds"], 0)


if __name__ == "__main__":
    unittest.main()
