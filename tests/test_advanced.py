import numpy as np
import pytest
from scipy.stats import norm, t

from curfew.advanced import bootstrap_parameters, profile_parameter
from curfew.data import Dataset
from curfew.fitting import fit
from curfew.inference import parameter_inference


@pytest.mark.parametrize("known", [False, True])
def test_linear_profile_matches_analytic_interval(known):
    x = np.linspace(0, 4, 30)
    y = 2 * x + 1 + np.random.default_rng(2).normal(0, 0.1, len(x))
    data = Dataset(x, y, sigma_y=np.full(len(x), 0.1) if known else None)
    result = fit(data, "linear")
    info = parameter_inference(data, result)
    profile = profile_parameter(data, result, "slope", points=11)
    width = (norm.ppf(0.975) if known else t.ppf(0.975, result.dof)) * info["standard_errors"][
        "slope"
    ]
    assert profile["interval"]["lower"] == pytest.approx(result.parameters[0] - width, rel=1e-5)
    assert profile["interval"]["upper"] == pytest.approx(result.parameters[0] + width, rel=1e-5)


def test_bootstrap_reproducibility_and_fixed_values():
    x = np.arange(15.0)
    data = Dataset(x, 2 * x + 1, sigma_y=np.full(15, 0.2))
    result = fit(data, "linear", fixed={"intercept": 1})
    first = bootstrap_parameters(
        data, result, options={"fixed": {"intercept": 1}}, repetitions=30, seed=4
    )
    second = bootstrap_parameters(
        data, result, options={"fixed": {"intercept": 1}}, repetitions=30, seed=4
    )
    assert first == second and first["successful"] == 30
    assert first["intervals"]["intercept"]["lower"] == 1
    assert first["intervals"]["slope"]["lower"] < 2 < first["intervals"]["slope"]["upper"]
    with pytest.raises(ValueError):
        profile_parameter(data, result, "intercept")


def test_profiles_preserve_polynomial_degree_and_fixed_constraints():
    x = np.linspace(-1, 1, 30)
    y = 1 + 2 * x + 0.5 * x * x + 0.1 * x**3
    data = Dataset(x, y, sigma_y=np.full(30, 0.1))
    result = fit(data, "polynomial", degree=3, fixed={"c0": 1}, bounds={"c3": [0, 1]})
    analysis = profile_parameter(data, result, "c1", points=7)
    assert analysis["interval"]["lower"] < 2 < analysis["interval"]["upper"]
    bootstrap = bootstrap_parameters(data, result, repetitions=20)
    assert bootstrap["intervals"]["c0"]["lower"] == 1
    assert len(bootstrap["parameter_names"]) == 4
