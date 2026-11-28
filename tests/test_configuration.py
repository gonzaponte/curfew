import numpy as np
import pytest

from curfew.custom import create_custom_model
from curfew.data import Dataset
from curfew.fitting import FitError, fit
from curfew.inference import parameter_inference


def test_fixed_parameters_bounds_and_degrees_of_freedom():
    x = np.arange(10.0)
    data = Dataset(x, 2 * x + 3, sigma_y=np.ones(10) * 0.2)
    result = fit(data, "linear", fixed={"intercept": 3})
    np.testing.assert_allclose(result.parameters, [2, 3], atol=1e-7)
    assert result.dof == 9
    info = parameter_inference(data, result, x)
    assert info["standard_errors"]["intercept"] == 0
    result = fit(data, "linear", bounds={"slope": [0, 1]}, initial={"slope": 0.5})
    assert result.parameters[0] == pytest.approx(1, abs=1e-5)
    assert "slope" in result.active_bounds
    assert not parameter_inference(data, result)["identifiable"]
    fixed = fit(data, "linear", fixed={"slope": 2, "intercept": 3})
    assert fixed.chi2 < 1e-20 and fixed.dof == 10


def test_custom_multistart_and_xy_constraints():
    x = np.linspace(0.1, 3, 25)
    data = Dataset(x, 2 * np.exp(-0.5 * x), sigma_x=np.full(25, 0.02), sigma_y=np.full(25, 0.1))
    model = create_custom_model("a*exp(-k*x)", ["a", "k"])
    result = fit(data, model, initial=[1, 0.3], bounds={"a": [0, 5], "k": [0, 2]}, starts=3)
    np.testing.assert_allclose(result.parameters, [2, 0.5], atol=1e-5)
    assert len(result.start_diagnostics) == 3
    assert "parameters" in result.start_diagnostics[0]
    fixed = fit(data, model, initial=[1, 0.5], fixed={"k": 0.5}, starts=2)
    assert fixed.dof == 24
    assert fixed.parameters[1] == 0.5


@pytest.mark.parametrize(
    "options",
    [
        {"bounds": {"oops": [0, 1]}},
        {"bounds": {"slope": [2, 1]}},
        {"fixed": {"slope": float("nan")}},
        {"starts": 0},
        {"starts": 9},
        {"bounds": {"slope": [0, 1]}, "fixed": {"slope": 2}},
    ],
)
def test_invalid_configuration(options):
    with pytest.raises(FitError):
        fit(Dataset(range(10), range(10)), "linear", **options)


def test_small_positive_parameter_is_not_misreported_at_zero_bound():
    x = np.arange(10.0)
    data = Dataset(x, 2e-7 * x + 3e-7, sigma_y=np.full(10, 1e-9))
    result = fit(data, "linear", initial=[2e-7, 3e-7], bounds={"slope": [0, None]})
    assert not result.active_bounds
    assert parameter_inference(data, result)["identifiable"]
