import json

import numpy as np
import pytest

from curfew.bridge import run
from curfew.custom import create_custom_model
from curfew.data import Dataset, DataValidationError, parse_csv, parse_table
from curfew.fitting import FitError, fit


@pytest.mark.parametrize(
    "sx,sy",
    [
        (None, [0, 1]),
        (None, [-1, 1]),
        (None, [np.nan, 1]),
        (None, [1]),
        ([1, 1], None),
        ([0, 1], [1, 1]),
        ([1], [1, 1]),
        ([[1, 2]], [1, 1]),
    ],
)
def test_invalid_uncertainties(sx, sy):
    with pytest.raises(DataValidationError):
        Dataset([1, 2], [2, 3], sigma_x=sx, sigma_y=sy)


def test_uncertainty_arrays_are_copied_and_read_only():
    sigma = np.array([0.1, 0.2])
    data = Dataset([1, 2], [2, 3], sigma_x=sigma, sigma_y=sigma)
    sigma[0] = 10
    assert data.sigma_x[0] == 0.1
    assert not data.sigma_x.flags.writeable
    assert not data.sigma_y.flags.writeable


def test_parsers():
    data = parse_table("X Y sy\n1 2 .2\n2 3 .4", has_header=True, uncertainties="y")
    np.testing.assert_allclose(data.sigma_y, [0.2, 0.4])
    both = parse_table("1 2 .1 .2\n2 3 .3 .4", uncertainties="xy")
    np.testing.assert_allclose(both.sigma_x, [0.1, 0.3])
    csv = parse_csv(
        "sy,label,X,sx,Y\n.2,foo,1,.1,2\n.4,bar,2,.3,3",
        has_header=True,
        x_column="X",
        y_column="Y",
        sigma_x_column="sx",
        sigma_y_column="sy",
    )
    np.testing.assert_allclose(csv.sigma_x, both.sigma_x)
    np.testing.assert_allclose(csv.sigma_y, both.sigma_y)
    for text in ("1 2 0", "1 2 NaN", "1\t2\t"):
        with pytest.raises(DataValidationError, match="Line 1, column 3"):
            parse_table(text, uncertainties="y")
    with pytest.raises(DataValidationError, match="distinct"):
        parse_csv("1,2,3", sigma_y_column=1)


def test_y_weighted_fit_and_chi_square():
    x = np.arange(5.0)
    y = np.array([1, 3, 5, 7, 30.0])
    sy = np.array([0.2, 0.2, 0.2, 0.2, 20])
    expected = np.linalg.lstsq(np.c_[x, np.ones(5)] / sy[:, None], y / sy, rcond=None)[0]
    result = fit(Dataset(x, y, sigma_y=sy), "linear")
    np.testing.assert_allclose(result.parameters, expected)
    assert abs(result.parameters[0] - 2) < 0.01
    assert result.chi2 == pytest.approx(np.sum(((y - result.fitted) / sy) ** 2))
    assert result.dof == 3
    assert result.reduced_chi2 == pytest.approx(result.chi2 / 3)
    plain = fit(Dataset(x, y), "linear")
    assert plain.chi2 == pytest.approx(np.sum((y - plain.fitted) ** 2))


def test_xy_fit_matches_analytic_deming_regression():
    x = np.array([0, 1.3, 1.7, 3.2, 3.8, 5.1])
    y = np.array([1, 3.1, 5.2, 6.9, 9.3, 10.8])
    sx, sy = np.full(6, 0.3), np.full(6, 0.5)
    xx = np.sum((x - x.mean()) ** 2)
    yy = np.sum((y - y.mean()) ** 2)
    xy = np.sum((x - x.mean()) * (y - y.mean()))
    ratio = (0.5 / 0.3) ** 2
    slope = (yy - ratio * xx + np.sqrt((yy - ratio * xx) ** 2 + 4 * ratio * xy**2)) / (2 * xy)
    result = fit(Dataset(x, y, sigma_x=sx, sigma_y=sy), "linear")
    np.testing.assert_allclose(result.parameters, [slope, y.mean() - slope * x.mean()], rtol=1e-5)
    objective = np.sum(
        ((result.adjusted_x - x) / sx) ** 2 + ((result.adjusted_fitted - y) / sy) ** 2
    )
    assert result.chi2 == pytest.approx(objective)
    assert not np.allclose(result.adjusted_x, x)
    scaled = fit(Dataset(x, y, sigma_x=2 * sx, sigma_y=2 * sy), "linear")
    np.testing.assert_allclose(result.parameters, scaled.parameters, rtol=1e-5)
    assert scaled.chi2 == pytest.approx(result.chi2 / 4, rel=1e-6)
    tiny = fit(Dataset(x, y, sigma_x=np.full(6, 1e-7), sigma_y=sy), "linear")
    weighted = fit(Dataset(x, y, sigma_y=sy), "linear")
    np.testing.assert_allclose(tiny.parameters, weighted.parameters, rtol=1e-5)


@pytest.mark.parametrize("mode", ["y", "xy"])
def test_custom_and_nonlinear_uncertainty_fits(mode):
    x = np.linspace(0.2, 3, 20)
    y = 2 * np.exp(-0.4 * x) + np.random.default_rng(2).normal(0, 0.01, len(x))
    data = Dataset(
        x, y, sigma_y=np.full(len(x), 0.05), sigma_x=np.full(len(x), 0.02) if mode == "xy" else None
    )
    for model, initial in [
        ("exponential", None),
        (create_custom_model("a*exp(b*x)", ["a", "b"]), [1, -0.2]),
    ]:
        result = fit(data, model, initial=initial)
        np.testing.assert_allclose(result.parameters, [2, -0.4], atol=0.03)
        assert np.isfinite(result.chi2)


def test_bridge_includes_objective_and_uncertainties():
    result = json.loads(
        run(
            json.dumps(
                {
                    "text": "0 1 .1 .2\n1 3.1 .1 .2\n2 5 .1 .2\n3 6.9 .1 .2",
                    "uncertainties": "xy",
                    "models": ["linear"],
                }
            )
        )
    )
    assert result["sigma_x"] == [0.1] * 4
    assert result["sigma_y"] == [0.2] * 4
    item = result["results"][0]
    assert item["chi2"] >= 0
    assert item["dof"] == 2
    assert item["reduced_chi2"] == item["chi2"] / 2


def test_joint_fit_reports_nonconvergence():
    data = Dataset(range(5), [1, 3, 4, 7, 10], sigma_x=[0.3] * 5, sigma_y=[0.5] * 5)
    with pytest.raises(FitError, match="did not converge"):
        fit(data, "linear", max_evaluations=1)
