"""Scientific regression cases beyond nominal parameter recovery."""

import numpy as np
import pytest

from curfew.custom import create_custom_model
from curfew.data import Dataset
from curfew.fitting import fit
from curfew.inference import parameter_inference
from curfew.models import get_model


def test_narrow_peak_recovery():
    x = np.linspace(1.96, 2.04, 160)
    expected = [3, 2, 0.003, 0.2]
    result = fit(Dataset(x, get_model("gaussian").evaluate(x, expected)), "gaussian")
    np.testing.assert_allclose(result.parameters, expected, rtol=1e-4, atol=1e-7)


def test_large_x_offset_warns_of_conditioning():
    x = 1e10 + np.arange(30.0)
    data = Dataset(x, 2 * x + 3)
    result = fit(data, "linear")
    assert any("condition" in warning for warning in result.warnings)
    assert not parameter_inference(data, result)["identifiable"]


def test_extreme_uncertainty_ratio_does_not_let_outlier_dominate():
    x = np.arange(10.0)
    y = 2 * x + 3
    y[-1] = 1e6
    result = fit(Dataset(x, y, sigma_y=[0.1] * 9 + [1e9]), "linear")
    np.testing.assert_allclose(result.parameters, [2, 3], atol=1e-5)
    assert np.isfinite(result.chi2)


def test_nearly_redundant_parameters_are_flagged():
    x = np.linspace(0, 3, 40)
    model = create_custom_model("a*x+b*x*(1+1e-12*x)", ["a", "b"])
    data = Dataset(x, 2 * x + np.random.default_rng(4).normal(0, 0.001, len(x)))
    result = fit(data, model, initial=[1, 1])
    assert not parameter_inference(data, result)["identifiable"]


@pytest.mark.parametrize("sx", [1e-6, 1e-2, 10.0])
def test_known_line_under_different_x_y_error_scales(sx):
    x = np.linspace(0.1, 3, 20)
    y = 2 * x + 1
    result = fit(Dataset(x, y, sigma_x=np.full(20, sx), sigma_y=np.full(20, 0.01)), "linear")
    np.testing.assert_allclose(result.parameters, [2, 1], atol=1e-5)
    assert result.chi2 < 1e-10
