import numpy as np
import pytest

from curfew.data import Dataset
from curfew.metrics import compare, metrics


def test_known_metrics():
    result = metrics([1, 2, 3], [1, 2, 4])
    assert result == {"SSR": 1, "RMSE": np.sqrt(1 / 3), "MAE": 1 / 3, "R²": 0.5}
    assert metrics([1, 1], [1, 1])["R²"] is None
    assert metrics([1, 2], [20, 20])["R²"] < 0


def test_invalid_metrics():
    with pytest.raises(ValueError):
        metrics([1], [np.nan])
    with pytest.raises((ValueError, FloatingPointError)):
        metrics([1e308, -1e308], [0, 0])


def test_comparison_keeps_failures_and_order():
    result = compare(Dataset(range(10), range(10)), [("power", {}), ("linear", {})])
    assert result[0]["error"]
    assert result[1]["metrics"]["SSR"] < 1e-20
