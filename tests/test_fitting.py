import numpy as np
import pytest

from curfew.data import Dataset
from curfew.fitting import FitError, fit
from curfew.models import get_model


@pytest.mark.parametrize(
    "name,p",
    [
        ("linear", [2, 3]),
        ("polynomial", [1, 2, 0.5]),
        ("exponential", [2, -0.3]),
        ("logarithmic", [2, 3]),
        ("power", [2, 1.3]),
        ("gaussian", [3, 2, 0.5, 1]),
    ],
)
def test_recovers_known_parameters(name, p):
    x = np.linspace(0.2, 4, 60)
    data = Dataset(x, get_model(name).evaluate(x, p))
    result = fit(data, name)
    np.testing.assert_allclose(result.parameters, p, rtol=1e-5, atol=1e-6)


def test_noisy_data():
    x = np.linspace(0, 5, 100)
    y = 2 * x + 3 + np.random.default_rng(1).normal(0, 0.05, len(x))
    np.testing.assert_allclose(fit(Dataset(x, y), "linear").parameters, [2, 3], atol=0.03)


def test_failures():
    for data, name in [
        (Dataset([1, 2], [2, 3]), "linear"),
        (Dataset([1] * 10, range(10)), "gaussian"),
        (Dataset(range(10), range(10)), "power"),
    ]:
        with pytest.raises(FitError):
            fit(data, name)
    with pytest.raises(FitError):
        fit(
            Dataset(np.linspace(0, 5, 30), np.sin(np.linspace(0, 5, 30))),
            "gaussian",
            initial=[1, 0, 1, 0],
            max_evaluations=1,
        )
