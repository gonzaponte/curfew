import json

from curfew.bridge import run


def test_browser_boundary_and_independent_failures():
    result = json.loads(
        run(json.dumps({"text": "0 1\n1 3\n2 5\n3 7", "models": ["linear", "power"]}))
    )
    assert result["results"][0]["metrics"]["SSR"] < 1e-20
    assert result["results"][1]["error"]
    assert len(result["results"][0]["curve_x"]) == 300
