"""Physical landmarks, synthetic recovery and independent derivative checks."""

import json

import numpy as np
import pytest

from curfew.bridge import run
from curfew.data import Dataset
from curfew.fitting import fit
from curfew.inference import model_derivatives, parameter_inference
from curfew.models import get_model

CASES = [
    ("sigmoid", [4, 4, 0.6, 0.3]),
    ("lorentzian", [3, 4, 0.7, 0.3]),
    ("decay", [4, 2, 0.3]),
    ("saturation", [4, 1.5, 0.3]),
    ("damped_oscillation", [3, 0.2, 0.7, 0.3, 0.4]),
]


def test_physical_landmarks_and_stable_sigmoid_tails():
    np.testing.assert_allclose(
        get_model("sigmoid").evaluate([-1e6, 0, 1e6], [4, 0, 1, 2]), [2, 4, 6]
    )
    np.testing.assert_allclose(get_model("lorentzian").evaluate([1, 2, 3], [4, 2, 1, 2]), [4, 6, 4])
    np.testing.assert_allclose(get_model("decay").evaluate([0, 2], [4, 2, 1]), [5, 1 + 4 / np.e])
    np.testing.assert_allclose(get_model("saturation").evaluate([0, 2], [4, 2, 1]), [1, 3])
    np.testing.assert_allclose(
        get_model("damped_oscillation").evaluate([0, 1], [4, 0.2, 1, 0, 1]),
        [5, 1 + 4 * np.exp(-0.2)],
    )


@pytest.mark.parametrize("name,p", CASES)
@pytest.mark.parametrize("mode", ["none", "y", "xy"])
def test_physical_models_recover_parameters_without_user_seeds(name, p, mode):
    x = np.linspace(0, 10, 100)
    y = get_model(name).evaluate(x, p)
    data = Dataset(
        x,
        y,
        sigma_y=np.full(len(x), 0.05) if mode != "none" else None,
        sigma_x=np.full(len(x), 0.01) if mode == "xy" else None,
    )
    result = fit(data, name)
    np.testing.assert_allclose(result.fitted, y, atol=1e-5)
    if name == "damped_oscillation":
        np.testing.assert_allclose(
            result.parameters[[0, 1, 2, 4]], np.asarray(p)[[0, 1, 2, 4]], rtol=1e-4
        )
        assert np.cos(result.parameters[3] - p[3]) == pytest.approx(1, abs=1e-6)
    else:
        np.testing.assert_allclose(result.parameters, p, rtol=1e-4, atol=1e-5)
    assert parameter_inference(data, result)["identifiable"]


@pytest.mark.parametrize("name,p", CASES)
def test_analytic_derivatives_match_independent_central_differences(name, p):
    x = np.linspace(0.2, 8, 17)
    model = get_model(name)
    p = np.array(p, dtype=float)
    jacobian, slope = model_derivatives(model, x, p)
    h = 1e-5
    columns = []
    for i in range(len(p)):
        step = np.zeros(len(p))
        step[i] = h
        columns.append((model.evaluate(x, p + step) - model.evaluate(x, p - step)) / (2 * h))
    np.testing.assert_allclose(jacobian, np.column_stack(columns), rtol=1e-5, atol=1e-7)
    np.testing.assert_allclose(
        slope, (model.evaluate(x + h, p) - model.evaluate(x - h, p)) / (2 * h), rtol=1e-5, atol=1e-7
    )


@pytest.mark.parametrize("name,p", CASES)
def test_constraints_robust_loss_and_fixed_parameters_preserve_physical_bounds(name, p):
    x = np.linspace(0, 10, 80)
    model = get_model(name)
    y = model.evaluate(x, p)
    y[40] += 2
    result = fit(
        Dataset(x, y), name, fixed={"baseline": p[-1]}, starts=2, loss="soft_l1", f_scale=0.02
    )
    assert result.parameters[-1] == p[-1]
    assert result.objective < result.chi2
    assert np.sqrt(np.mean((result.fitted - model.evaluate(x, p)) ** 2)) < 0.06
    bad = {
        "sigmoid": "width",
        "lorentzian": "gamma",
        "decay": "tau",
        "saturation": "half_saturation",
        "damped_oscillation": "frequency",
    }[name]
    with pytest.raises(ValueError, match="bounds"):
        fit(Dataset(x, model.evaluate(x, p)), name, fixed={bad: -1})


def test_saturation_domain_and_independent_candidate_bridge():
    with pytest.raises(ValueError, match="X >= 0"):
        get_model("saturation").evaluate([-1], [3, 2, 0])
    x = np.linspace(0, 10, 40)
    y = get_model("lorentzian").evaluate(x, [3, 4, 0.7, 0.3])
    payload = {
        "text": "\n".join(f"{a} {b}" for a, b in zip(x, y)),
        "models": ["lorentzian"],
        "instances": [
            {"id": "candidate-peak", "name": "lorentzian", "label": "Peak", "enabled": True}
        ],
    }
    response = json.loads(run(json.dumps(payload)))
    assert all("error" not in item for item in response["results"])
    assert response["results"][1]["label"] == "Peak"
    assert response["results"][0]["parameters"]["gamma"] == pytest.approx(0.7)


@pytest.mark.parametrize("name,p", CASES)
def test_suggestions_can_identify_new_physical_families(name, p):
    from curfew.suggestions import suggest_models

    x = np.linspace(0.1, 10, 72)
    response = suggest_models(Dataset(x, get_model(name).evaluate(x, p)))
    assert name in [item["name"] for item in response["items"]]
    assert len(response["items"]) <= 5
