"""Diagnostics calculated on original observations, without ranking models."""

import numpy as np

from .data import Dataset


def metrics(observed, predicted):
    data = Dataset(observed, predicted)
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        residuals = data.x - data.y
        ssr = float(np.sum(residuals**2))
        total = float(np.sum((data.x - np.mean(data.x)) ** 2))
        result = {
            "SSR": ssr,
            "RMSE": float(np.sqrt(ssr / len(data.x))),
            "MAE": float(np.mean(np.abs(residuals))),
            "R²": None if total == 0 else 1 - ssr / total,
        }
    if not all(value is None or np.isfinite(value) for value in result.values()):
        raise ValueError("Diagnostics overflowed; rescale the data.")
    return result


def compare(data, candidates):
    """Return independent outcomes in request order; failed models remain visible."""
    from .fitting import fit

    outcomes = []
    for name, options in candidates:
        try:
            result = fit(data, name, **options)
            outcomes.append(
                {
                    "model": name,
                    "result": result,
                    "metrics": metrics(data.y, result.fitted),
                    "error": None,
                }
            )
        except (ValueError, FloatingPointError) as error:
            outcomes.append({"model": name, "result": None, "metrics": None, "error": str(error)})
    return outcomes
