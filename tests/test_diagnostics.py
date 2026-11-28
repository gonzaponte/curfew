import numpy as np
import pytest

from curfew.data import Dataset
from curfew.diagnostics import residual_diagnostics
from curfew.fitting import fit


def test_joint_components_reproduce_objective():
    data = Dataset(range(5), [1, 3.1, 4.9, 7, 9.1], sigma_x=[0.1] * 5, sigma_y=[0.2] * 5)
    result = fit(data, "linear")
    diagnostics = residual_diagnostics(data, result)
    assert np.sum(np.array(diagnostics["x_correction"]) ** 2) + np.sum(
        np.array(diagnostics["y_correction"]) ** 2
    ) == pytest.approx(result.chi2)
    np.testing.assert_allclose(diagnostics["vertical"], data.y - result.fitted)
