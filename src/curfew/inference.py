"""Local linearized parameter inference and pointwise curve bands."""

import numpy as np
from scipy.linalg import solve_triangular
from scipy.special import expit
from scipy.stats import norm, t

from .noise import covariance as noise_covariance
from .noise import whitener


def derivative(function, values):
    """Adaptive central differences for custom functions; reject unstable estimates."""
    values = np.asarray(values, dtype=float)
    base = function(values)
    columns = []
    for index in range(len(values)):
        step = np.cbrt(np.finfo(float).eps) * max(abs(values[index]), 1.0)
        previous = None
        for attempt in range(14):
            plus = values.copy()
            plus[index] += step
            minus = values.copy()
            minus[index] -= step
            try:
                with np.errstate(over="raise", invalid="raise", divide="raise"):
                    try:
                        column = (function(plus) - function(minus)) / (2 * step)
                    except (ValueError, FloatingPointError):
                        try:
                            column = (function(plus) - base) / step
                        except (ValueError, FloatingPointError):
                            column = (base - function(minus)) / step
                if not np.all(np.isfinite(column)):
                    raise ValueError("Non-finite derivative.")
                if previous is not None and np.max(np.abs(column - previous)) <= 1e-5 * max(
                    float(np.max(np.abs(column))), 1e-300
                ):
                    columns.append(column)
                    break
                previous = column
            except (ValueError, FloatingPointError):
                pass
            step /= 10
        else:
            raise ValueError(
                "Numerical derivative is unstable; rescale parameters or review the expression domain."
            )
    return np.column_stack(columns) if columns else np.empty((len(base), 0))


def model_derivatives(model, x, p):
    """Analytic parameter and X derivatives for built-ins, adaptive fallback otherwise."""
    x = np.asarray(x, dtype=float)
    p = np.asarray(p, dtype=float)
    ones = np.ones_like(x)
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        if model.name == "linear":
            return np.column_stack([x, ones]), ones * p[0]
        if model.name == "polynomial":
            return np.polynomial.polynomial.polyvander(
                x, len(p) - 1
            ), np.polynomial.polynomial.polyval(x, np.polynomial.polynomial.polyder(p))
        if model.name == "logarithmic":
            return np.column_stack([np.log(x), ones]), p[0] / x
        if model.name == "exponential":
            term = np.exp(p[1] * x)
            return np.column_stack([term, p[0] * x * term]), p[0] * p[1] * term
        if model.name == "power":
            term = x ** p[1]
            return np.column_stack([term, p[0] * term * np.log(x)]), p[0] * p[1] * x ** (p[1] - 1)
        if model.name == "gaussian":
            q = (x - p[1]) / p[2]
            term = np.exp(-0.5 * q**2)
            return np.column_stack(
                [term, p[0] * term * q / p[2], p[0] * term * q**2 / p[2], ones]
            ), -p[0] * term * q / p[2]
        if model.name == "sigmoid":
            q = (x - p[1]) / p[2]
            value = expit(q)
            gradient = p[0] * value * (1 - value) / p[2]
            return np.column_stack([value, -gradient, -gradient * q, ones]), gradient
        if model.name == "lorentzian":
            q = (x - p[1]) / p[2]
            denominator = 1 + q * q
            gradient = 2 * p[0] * q / (p[2] * denominator**2)
            return np.column_stack([1 / denominator, gradient, gradient * q, ones]), -gradient
        if model.name == "decay":
            value = np.exp(-x / p[1])
            return np.column_stack([value, p[0] * value * x / p[1] ** 2, ones]), -p[0] * value / p[
                1
            ]
        if model.name == "saturation":
            denominator = p[1] + x
            return np.column_stack([x / denominator, -p[0] * x / denominator**2, ones]), p[0] * p[
                1
            ] / denominator**2
        if model.name == "damped_oscillation":
            envelope = np.exp(-p[1] * x)
            angle = 2 * np.pi * p[2] * x + p[3]
            cosine, sine = np.cos(angle), np.sin(angle)
            value = p[0] * envelope * cosine
            return np.column_stack(
                [
                    envelope * cosine,
                    -x * value,
                    -2 * np.pi * x * p[0] * envelope * sine,
                    -p[0] * envelope * sine,
                    ones,
                ]
            ), p[0] * envelope * (-p[1] * cosine - 2 * np.pi * p[2] * sine)
    jacobian = derivative(lambda values: model.evaluate(x, values), p)
    step = np.cbrt(np.finfo(float).eps) * np.maximum(np.abs(x), 1.0)
    previous = None
    for attempt in range(14):
        try:
            try:
                slope = (model.evaluate(x + step, p) - model.evaluate(x - step, p)) / (2 * step)
            except (ValueError, FloatingPointError):
                slope = (model.evaluate(x + step, p) - model.evaluate(x, p)) / step
            if previous is not None and np.max(np.abs(slope - previous)) <= 1e-5 * max(
                float(np.max(np.abs(slope))), 1e-300
            ):
                return jacobian, slope
            previous = slope
        except (ValueError, FloatingPointError):
            pass
        step /= 10
    raise ValueError("X derivative is unstable; rescale X or review the expression domain.")


def parameter_inference(data, result, grid=None):
    names = result.model.parameters
    fixed = getattr(result, "fixed", {})
    free = [i for i, name in enumerate(names) if name not in fixed]
    empty = {
        "identifiable": False,
        "standard_errors": {name: 0.0 if name in fixed else None for name in names},
        "covariance": None,
        "correlation": None,
        "condition_number": None,
        "warnings": [],
        "bands": None,
    }
    if getattr(result, "loss", "linear") != "linear":
        empty["warnings"] = [
            "Covariance intervals are withheld for robust loss. Consider bootstrap under an explicit noise model."
        ]
        return empty
    try:
        x = result.adjusted_x
        jacobian, slope = model_derivatives(result.model, x, result.parameters)
        if data.sigma_y is None:
            weighted = jacobian[:, free]
        elif data.sigma_x is None:
            weighted = whitener(data, "y")(jacobian[:, free])
        else:
            effective = noise_covariance(data, "y") + np.outer(slope, slope) * noise_covariance(
                data, "x"
            )
            weighted = solve_triangular(
                np.linalg.cholesky(effective), jacobian[:, free], lower=True
            )
        covariance = np.zeros((len(names), len(names)))
        condition = 1.0
        if free:
            column_scale = np.linalg.norm(weighted, axis=0)
            if np.any(column_scale == 0) or not np.all(np.isfinite(column_scale)):
                raise ValueError("A free parameter has zero or non-finite sensitivity.")
            balanced = weighted / column_scale
            _, singular, vh = np.linalg.svd(balanced, full_matrices=False)
            if len(singular) != len(free) or singular[-1] <= singular[0] * 1e-8 or singular[0] == 0:
                raise ValueError(
                    "Parameters are not independently determined; covariance is unreliable."
                )
            condition = float(singular[0] / singular[-1])
            scale = result.chi2 / result.dof if data.sigma_y is None else 1.0
            covariance[np.ix_(free, free)] = (
                ((vh.T / (singular**2)) @ vh) / np.outer(column_scale, column_scale) * scale
            )
        if getattr(result, "active_bounds", []):
            raise ValueError(
                "A parameter is at a bound; symmetric covariance intervals are unreliable."
            )
        if not np.all(np.isfinite(covariance)):
            raise ValueError("Parameter covariance is non-finite; rescale parameters.")
        errors = np.sqrt(np.maximum(np.diag(covariance), 0))
        correlation = []
        for i in range(len(names)):
            correlation.append(
                [
                    None
                    if errors[i] * errors[j] == 0
                    else float(np.clip(covariance[i, j] / (errors[i] * errors[j]), -1, 1))
                    for j in range(len(names))
                ]
            )
        bands = None
        if grid is not None:
            derivative_grid, _ = model_derivatives(result.model, grid, result.parameters)
            response_variance = np.maximum(
                np.einsum("ij,jk,ik->i", derivative_grid, covariance, derivative_grid), 0
            )
            critical = float(t.ppf(0.975, result.dof) if data.sigma_y is None else norm.ppf(0.975))
            predicted = result.model.evaluate(grid, result.parameters)
            width = critical * np.sqrt(response_variance)
            bands = {
                "confidence_lower": (predicted - width).tolist(),
                "confidence_upper": (predicted + width).tolist(),
                "prediction_lower": None,
                "prediction_upper": None,
            }
            if data.sigma_y is None:
                width = critical * np.sqrt(response_variance + result.chi2 / result.dof)
                bands.update(
                    prediction_lower=(predicted - width).tolist(),
                    prediction_upper=(predicted + width).tolist(),
                )
            if not all(values is None or np.all(np.isfinite(values)) for values in bands.values()):
                bands = None
        return {
            "identifiable": True,
            "standard_errors": dict(zip(names, errors.tolist())),
            "covariance": covariance.tolist(),
            "correlation": correlation,
            "condition_number": condition,
            "warnings": [
                "Local linearized errors; supplied uncertainties are treated as absolute."
                if data.sigma_y is not None
                else "Local linearized errors scaled by estimated residual variance."
            ],
            "bands": bands,
        }
    except (ValueError, FloatingPointError, np.linalg.LinAlgError) as error:
        empty["warnings"] = [str(error)]
        return empty
