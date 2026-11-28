import numpy as np
import pytest

from curfew.advanced import simulated_dataset
from curfew.data import Dataset, DataValidationError
from curfew.diagnostics import residual_diagnostics
from curfew.fitting import fit
from curfew.inference import parameter_inference
from curfew.suggestions import suggest_models


def test_gls_parameters_covariance_and_chi_square_match_closed_form():
    x = np.arange(12.0)
    y = 2 * x + 1 + np.random.default_rng(2).normal(0, 0.1, len(x))
    matrix = np.diag(np.linspace(0.01, 0.04, len(x))) + 0.02 * np.ones((len(x), len(x)))
    data = Dataset(x, y, cov_y=matrix)
    design = np.c_[x, np.ones(len(x))]
    inverse = np.linalg.inv(matrix)
    expected_cov = np.linalg.inv(design.T @ inverse @ design)
    expected = expected_cov @ design.T @ inverse @ y
    result = fit(data, "linear")
    info = parameter_inference(data, result)
    np.testing.assert_allclose(result.parameters, expected, rtol=1e-8)
    np.testing.assert_allclose(info["covariance"], expected_cov, rtol=1e-8)
    residual = y - result.fitted
    assert result.chi2 == pytest.approx(residual @ inverse @ residual)
    assert not data.cov_y.flags.writeable
    with pytest.raises(ValueError, match="Cross-fold"):
        suggest_models(data)


def test_joint_correlated_objective_and_simulation():
    x = np.linspace(0.1, 3, 12)
    y = 2 * x + 1 + np.random.default_rng(1).normal(0, 0.02, len(x))
    cx = np.eye(12) * 0.002 + 0.001
    cy = np.eye(12) * 0.01 + 0.002
    data = Dataset(x, y, cov_x=cx, cov_y=cy)
    result = fit(data, "linear")
    dx = result.adjusted_x - x
    dy = result.adjusted_fitted - y
    assert result.chi2 == pytest.approx(
        dx @ np.linalg.solve(cx, dx) + dy @ np.linalg.solve(cy, dy), rel=1e-7
    )
    diagnostics = residual_diagnostics(data, result)
    assert np.sum(np.array(diagnostics["x_correction"]) ** 2) + np.sum(
        np.array(diagnostics["y_correction"]) ** 2
    ) == pytest.approx(result.chi2)
    draws = simulated_dataset(data, result, np.random.default_rng(1))
    np.testing.assert_array_equal(draws.cov_x, cx)
    assert parameter_inference(data, result)["identifiable"]


@pytest.mark.parametrize(
    "matrix", [[[1, 2], [0, 1]], [[1, 2], [2, 1]], [[1]], [[1, np.nan], [np.nan, 1]]]
)
def test_invalid_covariances_are_rejected(matrix):
    with pytest.raises(DataValidationError):
        Dataset([1, 2], [2, 3], cov_y=matrix)
    with pytest.raises(DataValidationError):
        Dataset([1, 2], [2, 3], sigma_y=[1, 1], cov_y=np.eye(2) * 2)
