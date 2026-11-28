import json

import pytest

from curfew.bridge import run


def test_multiple_polynomial_and_custom_instances_are_independent():
    request = {
        "text": "\n".join(f"{x} {1 + 2 * x + 3 * x * x}" for x in range(12)),
        "models": ["linear"],
        "instances": [
            {
                "id": "candidate-quad",
                "name": "polynomial",
                "degree": 2,
                "label": "Quadratic",
                "enabled": True,
            },
            {"id": "candidate-cubic", "name": "polynomial", "degree": 3, "enabled": True},
            {
                "id": "candidate-custom",
                "name": "custom",
                "label": "",
                "enabled": True,
                "custom": {
                    "expression": "a+b*x+c*x**2",
                    "parameters": ["a", "b", "c"],
                    "initial": [1, 1, 1],
                },
            },
        ],
        "model_options": {"candidate-cubic": {"fixed": {"c3": 0}}},
    }
    data = json.loads(run(json.dumps(request)))
    assert len(data["results"]) == 4
    assert data["results"][1]["id"] == "candidate-quad"
    assert data["results"][1]["parameters"] == pytest.approx({"c0": 1, "c1": 2, "c2": 3})
    assert data["results"][2]["parameters"]["c3"] == 0
    assert data["results"][3]["parameters"] == pytest.approx({"a": 1, "b": 2, "c": 3})
    assert data["results"][3]["label"] == "custom variant 3"


def test_duplicate_instance_ids_are_rejected():
    request = {
        "text": "0 1\n1 3\n2 5\n3 7",
        "instances": [
            {"id": "candidate-a", "name": "linear"},
            {"id": "candidate-a", "name": "linear"},
        ],
    }
    with pytest.raises(ValueError, match="unique"):
        run(json.dumps(request))


def test_named_custom_candidates_keep_ids_and_optional_fallbacks():
    request = {
        "text": "0 1\n1 3\n2 5\n3 7\n4 9",
        "models": ["custom"],
        "custom": {
            "expression": "a*x+b",
            "parameters": ["a", "b"],
            "initial": [1, 0],
            "name": " My curve <test> ",
        },
        "instances": [
            {
                "id": "candidate-named",
                "name": "custom",
                "label": "",
                "custom": {
                    "expression": "a*x",
                    "parameters": ["a"],
                    "initial": [1],
                    "name": "Through origin",
                },
            },
            {
                "id": "candidate-unnamed",
                "name": "custom",
                "label": "",
                "custom": {"expression": "a*x", "parameters": ["a"], "initial": [1]},
            },
        ],
    }
    items = json.loads(run(json.dumps(request)))["results"]
    assert [item["label"] for item in items] == [
        "My curve <test>",
        "Through origin",
        "custom variant 2",
    ]
    assert [item["id"] for item in items] == ["custom", "candidate-named", "candidate-unnamed"]
    assert all(item["name"] == "custom" and "error" not in item for item in items)
    request["custom"]["name"] = ""
    assert json.loads(run(json.dumps(request)))["results"][0]["label"] == "custom"
