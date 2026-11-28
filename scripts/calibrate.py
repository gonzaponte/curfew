"""Generate an auditable calibration report outside the application UI."""

import argparse
import json
from pathlib import Path

from curfew.calibration import coverage_experiment


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--trials", type=int, default=200)
    parser.add_argument("--selection-trials", type=int, default=20)
    parser.add_argument("--output", default=".cache/calibration.json")
    options = parser.parse_args()
    cases = [
        coverage_experiment(name, trials=options.trials)
        for name in ["known_y", "estimated_noise", "xy", "correlated", "bounded", "weak"]
    ]
    cases.append(coverage_experiment("selected", trials=options.selection_trials))
    path = Path(options.output)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps({"format": "curfew-calibration", "scenarios": cases}, indent=2, allow_nan=False)
    )
    for case in cases:
        print(
            case["scenario"],
            case["conditional_coverage"],
            f"reported {case['reported']}/{case['trials']}",
        )
    print(path)


if __name__ == "__main__":
    main()
