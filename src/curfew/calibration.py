"""Reproducible Monte Carlo coverage checks, including withheld intervals."""

import numpy as np
from scipy.stats import binomtest

from .custom import create_custom_model
from .data import Dataset
from .fitting import fit
from .inference import parameter_inference
from .suggestions import suggest_models


def coverage_experiment(scenario="known_y", *, trials=200, seed=2026):
    if scenario not in (
        "known_y",
        "estimated_noise",
        "xy",
        "bounded",
        "weak",
        "selected",
        "correlated",
    ):
        raise ValueError("Unknown calibration scenario.")
    if not isinstance(trials, int) or not 5 <= trials <= 5000:
        raise ValueError("Use 5–5000 simulation trials.")
    rng = np.random.default_rng(seed)
    x = np.linspace(0.1, 4, 30)
    covered = reported = failed = 0
    selected = {}
    for _ in range(trials):
        true_slope = 0.0 if scenario == "bounded" else 2.0
        sy = np.linspace(0.1, 0.25, len(x)) if scenario == "known_y" else np.full(len(x), 0.15)
        observed_x = x + rng.normal(0, 0.05, len(x)) if scenario == "xy" else x
        cov_y = (
            np.outer(sy, sy)
            * 0.5 ** np.abs(np.subtract.outer(np.arange(len(x)), np.arange(len(x))))
            if scenario == "correlated"
            else None
        )
        noise = (
            rng.normal(size=len(x)) * sy
            if cov_y is None
            else np.linalg.cholesky(cov_y) @ rng.normal(size=len(x))
        )
        y = true_slope * x + 1 + noise
        data = Dataset(
            observed_x,
            y,
            sigma_y=None if scenario == "estimated_noise" else sy,
            cov_y=cov_y,
            sigma_x=np.full(len(x), 0.05) if scenario == "xy" else None,
        )
        try:
            model = "linear"
            options = {}
            if scenario == "bounded":
                options = {"bounds": {"slope": [0, None]}, "initial": {"slope": 0.01}}
            if scenario == "weak":
                model = create_custom_model("(a+b)*x+1", ["a", "b"])
                options = {"initial": [1, 1]}
            if scenario == "selected":
                suggestions = suggest_models(data)["items"]
                if not suggestions:
                    continue
                model = suggestions[0]["name"]
                selected[model] = selected.get(model, 0) + 1
                options = {"degree": suggestions[0].get("degree") or 2}
            result = fit(data, model, **options)
            info = parameter_inference(data, result, np.array([2.0]))
            if not info["bands"]:
                continue
            reported += 1
            covered += int(
                info["bands"]["confidence_lower"][0]
                <= true_slope * 2 + 1
                <= info["bands"]["confidence_upper"][0]
            )
        except (ValueError, FloatingPointError):
            failed += 1
    interval = binomtest(covered, reported).proportion_ci(method="wilson") if reported else None
    return {
        "scenario": scenario,
        "trials": trials,
        "seed": seed,
        "target": "mean response at X=2",
        "nominal": 0.95,
        "reported": reported,
        "withheld": trials - reported - failed,
        "failed": failed,
        "covered": covered,
        "conditional_coverage": covered / reported if reported else None,
        "unconditional_coverage": covered / trials,
        "coverage_wilson95": None
        if interval is None
        else [float(interval.low), float(interval.high)],
        "selected_families": selected,
        "note": "Finite-simulation diagnostic, not a calibration guarantee. Selection, boundaries and non-identifiability can change coverage.",
    }
