import numpy as np
import pytest

from curfew.models import get_model


@pytest.mark.parametrize(
    "name,p,x,y",
    [
        ("linear", [2, 1], [0, 1], [1, 3]),
        ("polynomial", [1, 2, 3], [0, 2], [1, 17]),
        ("exponential", [2, 0], [0, 1], [2, 2]),
        ("logarithmic", [2, 1], [1, np.e], [1, 3]),
        ("power", [2, 3], [1, 2], [2, 16]),
        ("gaussian", [2, 1, 3, 4], [1], [6]),
    ],
)
def test_equations(name, p, x, y):
    np.testing.assert_allclose(get_model(name).evaluate(x, p), y)


@pytest.mark.parametrize("degree", [0, 7, True, 2.5])
def test_degree_limits(degree):
    with pytest.raises(ValueError):
        get_model("polynomial", degree)


@pytest.mark.parametrize("name,p", [("power", [1, 2]), ("logarithmic", [1, 2])])
def test_positive_domains(name, p):
    with pytest.raises(ValueError):
        get_model(name).evaluate([0], p)


def test_invalid_parameters():
    for p in ([1], [1, np.inf]):
        with pytest.raises(ValueError):
            get_model("linear").evaluate([1], p)
    with pytest.raises(ValueError):
        get_model("gaussian").evaluate([1], [1, 0, 0, 0])
