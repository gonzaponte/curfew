"""Unweighted least-squares fitting with explicit convergence diagnostics."""

import warnings
from dataclasses import dataclass

import numpy as np
from scipy.optimize import OptimizeWarning, curve_fit

from .data import Dataset
from .models import Model, get_model


class FitError(ValueError):
    """A model could not be estimated reliably for the supplied observations."""


@dataclass
class FitResult:
    model: Model
    parameters: np.ndarray
    fitted: np.ndarray
    warnings: list[str]


def _initial(model, x, y):
    if model.name == "gaussian":
        baseline = float(np.min(y))
        return [float(np.ptp(y)) or 1, float(x[np.argmax(y)]), float(np.ptp(x)) / 4, baseline]
    if model.name in ("exponential", "power"):
        transformed = x if model.name == "exponential" else np.log(x)
        if np.all(y > 0):
            slope, intercept = np.polyfit(transformed, np.log(y), 1)
            with np.errstate(over="ignore"):
                amplitude = np.exp(intercept)
            if np.isfinite(amplitude):
                return [float(amplitude), float(slope)]
        return [float(np.mean(y)) or 1, 0.0 if model.name == "exponential" else 1.0]
    return np.ones(len(model.parameters))


def fit(data: Dataset, name: str | Model, *, degree=2, initial=None, max_evaluations=10000):
    model = get_model(name, degree) if isinstance(name, str) else name
    name = model.name
    x, y = data.x, data.y
    count = len(model.parameters)
    if len(x) <= count:
        raise FitError(f"Need more than {count} observations for this model.")
    if np.unique(x).size < count and name in ("linear", "polynomial"):
        raise FitError("Insufficient distinct X values for this model.")
    if np.ptp(x) == 0:
        raise FitError("X must vary to estimate a curve.")
    notes = []
    try:
        if name in ("linear", "polynomial", "logarithmic"):
            if name == "logarithmic":
                model.evaluate(x, [1, 0])
                design = np.column_stack([np.log(x), np.ones_like(x)])
            elif name == "linear":
                design = np.column_stack([x, np.ones_like(x)])
            else:
                design = np.polynomial.polynomial.polyvander(x, degree)
            parameters, _, rank, singular = np.linalg.lstsq(design, y, rcond=None)
            if rank != count:
                raise FitError("Design matrix is rank deficient; rescale X or reduce degree.")
            if singular[0] / singular[-1] > 1e8:
                notes.append(
                    "Poorly conditioned model: rescale X and interpret parameters cautiously."
                )
        else:
            if name == "power" and np.any(x <= 0):
                raise FitError("Power law requires X > 0.")
            if name == "custom" and initial is None:
                raise FitError("Provide initial values for the custom parameters.")
            guess = _initial(model, x, y) if initial is None else initial
            guess = np.asarray(guess, dtype=float)
            model.evaluate(x, guess)
            lower, upper = np.full(count, -np.inf), np.full(count, np.inf)
            if name == "gaussian":
                lower[2] = np.finfo(float).eps
            with warnings.catch_warnings(record=True) as captured:
                warnings.simplefilter("always", OptimizeWarning)
                parameters, _ = curve_fit(
                    lambda values, *p: model.evaluate(values, p),
                    x,
                    y,
                    p0=guess,
                    bounds=(lower, upper),
                    maxfev=max_evaluations,
                )
            notes.extend(str(item.message) for item in captured)
        fitted = model.evaluate(x, parameters)
    except (ValueError, RuntimeError, FloatingPointError, np.linalg.LinAlgError) as error:
        raise FitError(f"{name} fit failed: {error}") from error
    return FitResult(model, parameters, fitted, notes)
