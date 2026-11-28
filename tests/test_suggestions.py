import json

import numpy as np
import pytest

from curfew.bridge import run
from curfew.data import Dataset
from curfew.models import get_model
from curfew.suggestions import _loss, suggest_models


@pytest.mark.parametrize(
    "name,parameters",
    [
        ("linear", [2, 3]),
        ("polynomial", [1, 2, 0.5]),
        ("exponential", [2, -0.6]),
        ("gaussian", [3, 2, 0.4, 1]),
    ],
)
def test_known_families(name, parameters):
    x = np.linspace(0.1, 4, 36)
    y = get_model(name).evaluate(x, parameters)
    result = suggest_models(Dataset(x, y))
    assert result["items"][0]["name"] == name
    assert 1 <= len(result["items"]) <= 5
    assert all(item["score"] < result["baseline_score"] * 0.9 for item in result["items"])
    assert all(np.isfinite(item["score"]) for item in result["items"])


def test_negative_domain_and_too_little_data():
    x = np.linspace(-2, 2, 15)
    result = suggest_models(Dataset(x, 2 * x + 1))
    skipped = {item["name"]: item["reason"] for item in result["skipped"]}
    assert "power" in skipped and "logarithmic" in skipped
    with pytest.raises(ValueError, match="9 observations"):
        suggest_models(Dataset(range(5), range(5)))
    with pytest.raises(ValueError, match="6 distinct"):
        suggest_models(Dataset([0] * 4 + [1] * 4 + [2] * 4, range(12)))
    constant = suggest_models(Dataset(range(12), [2] * 12))
    assert not constant["items"] and "constant" in constant["note"]


def test_scores_and_suggestions_are_order_and_unit_invariant():
    x = np.linspace(0.2, 4, 30)
    y = 2 * x + 3 + np.random.default_rng(1).normal(0, 0.03, len(x))
    first = suggest_models(Dataset(x, y))
    reverse = suggest_models(Dataset(x[::-1], y[::-1]))
    scaled = suggest_models(Dataset(x, y * 1e-9))
    assert (
        first["items"][0]["name"]
        == reverse["items"][0]["name"]
        == scaled["items"][0]["name"]
        == "linear"
    )
    assert first["items"][0]["score"] == pytest.approx(reverse["items"][0]["score"])
    assert scaled["items"][0]["score"] == pytest.approx(
        first["items"][0]["score"] * 1e-18, rel=1e-5, abs=1e-30
    )


@pytest.mark.parametrize("both", [False, True])
def test_uncertainty_aware_scoring(both):
    x = np.linspace(0.1, 4, 18)
    y = 2 * x + 1 + np.random.default_rng(3).normal(0, 0.02, len(x))
    data = Dataset(
        x, y, sigma_y=np.full(len(x), 0.1), sigma_x=np.full(len(x), 0.05) if both else None
    )
    model = get_model("linear")
    expected = np.sum((y - (2 * x + 1)) ** 2 / (0.1**2 + (2 * 0.05) ** 2 if both else 0.1**2))
    assert _loss(model, [2, 1], data) == pytest.approx(expected, rel=1e-5)
    result = suggest_models(data)
    assert result["items"][0]["name"] == "linear"
    assert "normalized" in result["score_label"]


def test_candidate_failure_does_not_hide_other_suggestions(monkeypatch):
    from curfew import suggestions

    original = suggestions.fit

    def fail_gaussian(data, name, **options):
        if name == "gaussian":
            raise ValueError("did not converge")
        return original(data, name, **options)

    monkeypatch.setattr(suggestions, "fit", fail_gaussian)
    x = np.linspace(0.1, 3, 18)
    result = suggest_models(Dataset(x, 2 * x + 1))
    assert result["items"][0]["name"] == "linear"
    assert any(
        item["name"] == "gaussian" and "converge" in item["reason"] for item in result["skipped"]
    )


def test_bridge_suggestions_ignore_manual_custom_and_preserve_uncertainties():
    rows = "\n".join(f"{x} {2 * x + 1} .1" for x in range(12))
    request = {
        "text": rows,
        "uncertainties": "y",
        "action": "suggest",
        "models": ["custom"],
        "custom": {"expression": "bad"},
    }
    result = json.loads(run(json.dumps(request)))
    assert result["suggestions"]["items"][0]["name"] == "linear"
    assert result["sigma_y"] == [0.1] * 12
    assert result["results"] == []


def test_validation_boundaries_and_group_integrity():
    from curfew.suggestions import validation_folds

    data = Dataset(range(24), np.arange(24) ** 2)
    for train, test in validation_folds(data, "forward"):
        assert np.max(data.x[train]) < np.min(data.x[test])
    groups = ["batch" + str(index // 4) for index in range(24)]
    for train, test in validation_folds(data, "grouped", groups):
        assert set(np.array(groups)[train]).isdisjoint(np.array(groups)[test])
    result = suggest_models(data, validation="blocked")
    assert result["items"][0]["name"] == "polynomial"
    assert len(result["items"][0]["fold_scores"]) == 3
    with pytest.raises(ValueError):
        suggest_models(data, validation="grouped", groups=["one"] * 24)
