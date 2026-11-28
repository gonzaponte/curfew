import pytest

from curfew.calibration import coverage_experiment


@pytest.mark.parametrize("scenario", ["known_y", "estimated_noise", "xy", "correlated"])
def test_regular_linear_mean_response_coverage(scenario):
    result = coverage_experiment(scenario, trials=160, seed=123)
    assert result["reported"] == 160 and result["failed"] == 0
    assert 0.88 <= result["conditional_coverage"] <= 0.995
    assert len(result["coverage_wilson95"]) == 2


def test_weak_models_do_not_manufacture_confidence_intervals():
    result = coverage_experiment("weak", trials=8)
    assert result["reported"] == 0 and result["withheld"] == 8
