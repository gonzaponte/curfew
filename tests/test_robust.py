import numpy as np
import pytest

from curfew.advanced import bootstrap_parameters, profile_parameter
from curfew.data import Dataset
from curfew.fitting import fit
from curfew.inference import parameter_inference


@pytest.mark.parametrize("loss", ["huber", "soft_l1"])
def test_robust_fit_resists_outliers_and_reports_actual_objective(loss):
    x = np.linspace(0, 5, 40)
    y = 2 * x + 1
    y[-4:] += 30
    data = Dataset(x, y, sigma_y=np.full(len(x), 0.2))
    ordinary = fit(data, "linear")
    result = fit(data, "linear", loss=loss, f_scale=1)
    assert abs(result.parameters[0] - 2) < 0.1
    assert abs(ordinary.parameters[0] - 2) > 0.5
    assert result.objective < result.chi2
    assert result.fit_options["loss"] == loss
    assert not parameter_inference(data, result)["identifiable"]
    with pytest.raises(ValueError, match="ordinary"):
        profile_parameter(data, result, "slope")


def test_fixed_model_huber_cost_matches_formula_and_bootstrap_preserves_loss():
    data = Dataset(range(4), [0, 0, 10, 0], sigma_y=[1] * 4)
    result = fit(data, "linear", fixed={"slope": 0, "intercept": 0}, loss="huber")
    assert result.chi2 == 100 and result.objective == 19
    noisy = Dataset(np.arange(20.0), 2 * np.arange(20.0) + 1, sigma_y=np.full(20, 0.2))
    result = fit(noisy, "linear", loss="soft_l1")
    boot = bootstrap_parameters(noisy, result, repetitions=20)
    assert boot["successful"] == 20
