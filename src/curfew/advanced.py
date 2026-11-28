"""Explicit, bounded-cost profile and parametric bootstrap inference."""

from collections import Counter

import numpy as np
from scipy.optimize import brentq
from scipy.stats import chi2, f

from .data import Dataset
from .fitting import fit
from .inference import parameter_inference


def _known_noise(data):
    return data.sigma_y is not None or getattr(data, "cov_y", None) is not None


def _options(result, options):
    return (
        {
            "degree": len(result.model.parameters) - 1 if result.model.name == "polynomial" else 2,
            "fixed": dict(result.fixed),
        }
        | getattr(result, "fit_options", {})
        | dict(options or {})
        | {"initial": dict(zip(result.model.parameters, result.parameters.tolist()))}
    )


def profile_parameter(
    data, result, parameter, *, options=None, points=21, lower=None, upper=None, progress=None
):
    if getattr(result, "loss", "linear") != "linear":
        raise ValueError(
            "χ²/F profile intervals require ordinary least squares; use bootstrap for robust estimators."
        )
    names = result.model.parameters
    if parameter not in names or parameter in result.fixed:
        raise ValueError("Choose a free fitted parameter for profiling.")
    if not isinstance(points, int) or isinstance(points, bool) or not 5 <= points <= 61:
        raise ValueError("Profile points must be an integer from 5 to 61.")
    settings = _options(result, options)
    fixed = settings.get("fixed", {})
    index = names.index(parameter)
    center = float(result.parameters[index])
    known = _known_noise(data)
    if not known and result.chi2 <= (
        100 * np.finfo(float).eps * float(np.max(np.abs(data.y)))
    ) ** 2 * len(data.y):
        raise ValueError("Estimated-noise profiling needs nonzero residual variance.")
    threshold = float(chi2.ppf(0.95, 1) if known else f.ppf(0.95, 1, result.dof))
    info = parameter_inference(data, result)
    error = info["standard_errors"][parameter]
    span = 4 * error if error is not None and error > 0 else max(abs(center) * 0.5, 1.0)
    limits = (settings.get("bounds") or {}).get(parameter, [None, None])
    lower = center - span if lower is None else float(lower)
    upper = center + span if upper is None else float(upper)
    if limits[0] is not None:
        lower = max(lower, float(limits[0]))
    if limits[1] is not None:
        upper = min(upper, float(limits[1]))
    if not np.isfinite(lower + upper) or not lower < upper or not lower <= center <= upper:
        raise ValueError("Profile range must be finite, increasing and contain the fitted value.")
    cache = {}
    warnings = [
        "Regular-model profile thresholds are approximate for nonlinear models and at boundaries. Missing endpoints mean the range did not close the interval."
    ]

    def evaluate(value):
        key = float(value)
        if key not in cache:
            try:
                profiled = fit(
                    data,
                    result.model,
                    **(settings | {"fixed": fixed | {parameter: key}, "max_evaluations": 3000}),
                )
                difference = profiled.chi2 - result.chi2
                statistic = difference if known else difference / (result.chi2 / result.dof)
                cache[key] = {
                    "value": key,
                    "statistic": float(statistic),
                    "chi2": profiled.chi2,
                    "error": None,
                }
            except (ValueError, FloatingPointError) as error:
                cache[key] = {"value": key, "statistic": None, "chi2": None, "error": str(error)}
        return cache[key]

    grid = np.unique(np.r_[np.linspace(lower, upper, points), center])
    for count, value in enumerate(grid, 1):
        evaluate(value)
        if progress:
            progress(count, len(grid), "Profiling " + parameter)

    def crossing(values):
        previous = center
        for value in values:
            item = evaluate(value)
            if item["statistic"] is None:
                return None
            if item["statistic"] >= threshold:

                def target(v):
                    score = evaluate(v)["statistic"]
                    if score is None:
                        raise ValueError("Profile refit failed while refining interval.")
                    return score - threshold

                try:
                    return float(
                        brentq(
                            target,
                            min(previous, value),
                            max(previous, value),
                            xtol=np.finfo(float).eps * max(abs(previous), abs(value), 1e-12) * 10,
                            rtol=1e-8,
                            maxiter=50,
                        )
                    )
                except ValueError:
                    return None
            previous = value
        return None

    interval = {
        "lower": crossing(grid[grid < center][::-1]),
        "upper": crossing(grid[grid > center]),
    }
    if any(item["statistic"] is not None and item["statistic"] < -1e-5 for item in cache.values()):
        warnings.append(
            "Profiling found a better objective than the baseline. Refit with more starts; the interval is withheld."
        )
        interval = {"lower": None, "upper": None}
    return {
        "type": "profile",
        "parameter": parameter,
        "equation": result.model.equation,
        "center": center,
        "threshold": threshold,
        "statistic_label": "Δχ²" if known else "Profile F statistic",
        "confidence": 0.95,
        "interval": interval,
        "points": sorted(cache.values(), key=lambda item: item["value"]),
        "warnings": warnings,
    }


def simulated_dataset(data, result, rng):
    """Generate an independent experiment conditional on fitted latent X."""
    x = result.adjusted_x if data.sigma_x is not None else data.x
    y = result.model.evaluate(x, result.parameters)
    if data.sigma_x is not None:
        x = x + (
            np.linalg.cholesky(data.cov_x) @ rng.normal(size=len(x))
            if data.cov_x is not None
            else rng.normal(size=len(x)) * data.sigma_x
        )
    noise = data.sigma_y if data.sigma_y is not None else np.sqrt(result.chi2 / result.dof)
    if data.sigma_y is None and getattr(result, "loss", "linear") != "linear":
        residual = data.y - result.fitted
        noise = 1.482602218505602 * np.median(np.abs(residual - np.median(residual)))
        if noise <= 0:
            raise ValueError("Robust residual scale is zero; supply measurement uncertainties.")
    y = y + (
        np.linalg.cholesky(data.cov_y) @ rng.normal(size=len(y))
        if data.cov_y is not None
        else rng.normal(size=len(y)) * noise
    )
    return Dataset(
        x, y, sigma_x=data.sigma_x, sigma_y=data.sigma_y, cov_x=data.cov_x, cov_y=data.cov_y
    )


def bootstrap_parameters(data, result, *, options=None, repetitions=200, seed=0, progress=None):
    if (
        isinstance(repetitions, bool)
        or not isinstance(repetitions, int)
        or not 20 <= repetitions <= 2000
    ):
        raise ValueError("Bootstrap repetitions must be an integer from 20 to 2000.")
    if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed < 2**32:
        raise ValueError("Seed must be a 32-bit nonnegative integer.")
    if not _known_noise(data) and result.chi2 <= (
        100 * np.finfo(float).eps * float(np.max(np.abs(data.y)))
    ) ** 2 * len(data.y):
        raise ValueError("Bootstrap needs nonzero estimated noise or supplied uncertainties.")
    rng = np.random.default_rng(seed)
    samples = []
    failures = Counter()
    settings = _options(result, options)
    for index in range(repetitions):
        try:
            simulated = simulated_dataset(data, result, rng)
            trial = fit(simulated, result.model, **(settings | {"max_evaluations": 3000}))
            samples.append(trial.parameters.tolist())
        except (ValueError, FloatingPointError) as error:
            failures[str(error)] += 1
        if progress:
            progress(index + 1, repetitions, "Parametric bootstrap")
    acceptable = len(samples) >= 20 and len(samples) >= 0.8 * repetitions
    intervals = None
    if acceptable:
        values = np.asarray(samples)
        intervals = {
            name: {
                "lower": float(np.quantile(values[:, i], 0.025)),
                "upper": float(np.quantile(values[:, i], 0.975)),
                "median": float(np.median(values[:, i])),
                "standard_error": float(np.std(values[:, i], ddof=1)),
            }
            for i, name in enumerate(result.model.parameters)
        }
    warnings = [
        "Percentile intervals are conditional on the fitted Gaussian noise model and fitting procedure; fixed values are not resampled."
    ]
    if not acceptable:
        warnings.append("Intervals withheld: fewer than 20 or 80% of requested refits succeeded.")
    return {
        "type": "bootstrap",
        "method": "Parametric Gaussian bootstrap",
        "equation": result.model.equation,
        "confidence": 0.95,
        "seed": seed,
        "requested": repetitions,
        "successful": len(samples),
        "failed": repetitions - len(samples),
        "intervals": intervals,
        "samples": samples,
        "parameter_names": list(result.model.parameters),
        "failures": dict(failures.most_common(5)),
        "warnings": warnings,
    }
