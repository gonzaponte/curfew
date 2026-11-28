import json

import numpy as np
import pytest

from curfew.bridge import run
from curfew.custom import create_custom_model
from curfew.data import Dataset
from curfew.fitting import FitError, fit


@pytest.mark.parametrize(
    "expression,names,parameters,initial",
    [
        ("a*x+b", ["a", "b"], [2, 3], [1, 0]),
        ("a*exp(-k*x)+c", ["a", "k", "c"], [2, 0.7, 1], [1, 0.5, 0]),
        ("a/(1+exp(-k*(x-c)))", ["a", "k", "c"], [3, 1.5, 2], [2, 1, 1]),
        ("a", ["a"], [3], [1]),
    ],
)
def test_custom_parameter_recovery(expression, names, parameters, initial):
    model = create_custom_model(expression, names)
    x = np.linspace(0.1, 5, 60)
    result = fit(Dataset(x, model.evaluate(x, parameters)), model, initial=initial)
    np.testing.assert_allclose(result.parameters, parameters, rtol=1e-5, atol=1e-6)


def test_math_functions_and_arithmetic():
    expression = "a + sin(pi/2) + cos(0) + tan(0) + log(e) + log10(100) + sqrt(4) + abs(-2) + sinh(0) + cosh(0) + tanh(0) + x**2 / 2"
    model = create_custom_model(expression, ["a"])
    np.testing.assert_allclose(model.evaluate([0, 2], [1]), [11, 13])
    assert model.equation == "y = " + expression


@pytest.mark.parametrize(
    "expression,parameters",
    [
        ("__import__('os')", ["a"]),
        ("x.__class__", ["a"]),
        ("x[0]", ["a"]),
        ("[a for a in x]", ["a"]),
        ("lambda x: x", ["a"]),
        ("a if x else 0", ["a"]),
        ("np.exp(a*x)", ["a"]),
        ("exp(a, x)", ["a"]),
        ("exp(a, out=x)", ["a"]),
        ("a^2", ["a"]),
        ("a*x + missing", ["a"]),
        ("'a'", ["a"]),
        ("True", ["a"]),
        ("a + 1j", ["a"]),
        ("a+1e999", ["a"]),
        ("a*x", ["a", "a"]),
        ("a*x", ["a", "b"]),
        ("x*x", ["x"]),
        ("exp*x", ["exp"]),
        ("a*x", ["not valid"]),
        ("a*x", []),
        ("a*x", "a"),
        ("", ["a"]),
        (None, ["a"]),
        ("a+", ["a"]),
        ("a+" + "1+" * 150 + "1", ["a"]),
        ("a" * 1001, ["a"]),
    ],
)
def test_invalid_expressions_and_parameter_names(expression, parameters):
    with pytest.raises(ValueError):
        create_custom_model(expression, parameters)


@pytest.mark.parametrize("expression", ["a/x", "log(x)+a", "sqrt(x)+a", "exp(a*x)"])
def test_domain_and_overflow_errors(expression):
    model = create_custom_model(expression, ["a"])
    x = [0] if expression == "a/x" else [-1] if expression != "exp(a*x)" else [1000]
    with pytest.raises(ValueError, match="undefined"):
        model.evaluate(x, [1])


def test_invalid_initial_values_and_convergence():
    model = create_custom_model("a*exp(b*x)", ["a", "b"])
    data = Dataset(np.linspace(0, 3, 30), np.linspace(1, 4, 30))
    for initial in (None, [1], [1, np.nan], ["", "1"]):
        with pytest.raises(FitError):
            fit(data, model, initial=initial)
    with pytest.raises(FitError):
        fit(data, model, initial=[1, 1], max_evaluations=1)


def test_bridge_custom_comparison_and_invalid_formula():
    request = {
        "text": "0 3\n1 5\n2 7\n3 9\n4 11",
        "models": ["custom", "linear"],
        "custom": {"expression": "a*x+b", "parameters": ["a", "b"], "initial": ["1", "0"]},
    }
    result = json.loads(run(json.dumps(request)))
    custom = result["results"][0]
    assert custom["equation"] == "y = a*x+b"
    assert custom["parameters"] == pytest.approx({"a": 2, "b": 3})
    assert custom["metrics"]["SSR"] < 1e-20
    assert len(custom["fitted"]) == len(custom["residuals"]) == 5
    assert len(custom["curve_y"]) == 300
    request["custom"]["expression"] = "np.exp(a*x)"
    result = json.loads(run(json.dumps(request)))
    assert result["results"][0]["error"]
    assert "error" not in result["results"][1]


@pytest.mark.parametrize(
    "name, expected",
    [(None, "custom"), ("", "custom"), ("   ", "custom"), ("  Decay τ  ", "Decay τ")],
)
def test_optional_custom_names_are_display_metadata(name, expected):
    model = create_custom_model("a*x", ["a"], name=name)
    assert model.display_name == expected
    assert model.name == "custom"
    np.testing.assert_allclose(model.evaluate([1, 2], [3]), [3, 6])


@pytest.mark.parametrize("name", [42, {}, "x" * 81])
def test_invalid_custom_names_are_rejected(name):
    with pytest.raises(ValueError, match="names"):
        create_custom_model("a*x", ["a"], name=name)
