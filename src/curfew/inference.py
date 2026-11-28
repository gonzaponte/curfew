"""Local linearized parameter inference and pointwise curve bands."""

import numpy as np
from scipy.stats import norm, t


def derivative(function, values):
    """Scale-aware central differences, with a one-sided domain fallback."""
    values = np.asarray(values, dtype=float)
    base = function(values)
    columns = []
    for index in range(len(values)):
        step = np.cbrt(np.finfo(float).eps) * max(abs(values[index]), 1.0)
        plus = values.copy()
        plus[index] += step
        minus = values.copy()
        minus[index] -= step
        try:
            column = (function(plus) - function(minus)) / (2 * step)
        except (ValueError, FloatingPointError):
            try:
                column = (function(plus) - base) / step
            except (ValueError, FloatingPointError):
                column = (base - function(minus)) / step
        columns.append(column)
    return np.column_stack(columns) if columns else np.empty((len(base), 0))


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
    try:
        x = result.adjusted_x
        jacobian = derivative(lambda p: result.model.evaluate(x, p), result.parameters)
        if data.sigma_y is None:
            variance = np.full(len(x), result.chi2 / result.dof)
            scale = 1.0
            weighted = jacobian[:, free]
        else:
            variance = data.sigma_y**2
            if data.sigma_x is not None:
                step = np.cbrt(np.finfo(float).eps) * np.maximum(np.abs(x), 1.0)
                try:
                    slope = (
                        result.model.evaluate(x + step, result.parameters)
                        - result.model.evaluate(x - step, result.parameters)
                    ) / (2 * step)
                except (ValueError, FloatingPointError):
                    slope = (
                        result.model.evaluate(x + step, result.parameters) - result.adjusted_fitted
                    ) / step
                variance = variance + (slope * data.sigma_x) ** 2
            weighted = jacobian[:, free] / np.sqrt(variance)[:, None]
            scale = 1.0
        covariance = np.zeros((len(names), len(names)))
        condition = 1.0
        if free:
            _, singular, vh = np.linalg.svd(weighted, full_matrices=False)
            if len(singular) != len(free) or singular[-1] <= singular[0] * 1e-8 or singular[0] == 0:
                raise ValueError(
                    "Parameters are not independently determined; covariance is unreliable."
                )
            condition = float(singular[0] / singular[-1])
            scale = result.chi2 / result.dof if data.sigma_y is None else 1.0
            covariance[np.ix_(free, free)] = (vh.T / (singular**2)) @ vh * scale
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
            derivative_grid = derivative(
                lambda p: result.model.evaluate(grid, p), result.parameters
            )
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
