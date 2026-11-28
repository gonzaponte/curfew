"""Residual diagnostics computed consistently with the minimized objective."""

from .noise import whitener


def residual_diagnostics(data, result):
    wy = whitener(data, "y")
    wx = whitener(data, "x")
    vertical = data.y - result.fitted
    normalized = None if data.sigma_y is None else wy(vertical)
    x_correction = None if data.sigma_x is None else wx(result.adjusted_x - data.x)
    y_correction = None if data.sigma_y is None else wy(result.adjusted_fitted - data.y)
    return {
        "correlated": data.cov_y is not None or data.cov_x is not None,
        "vertical": vertical.tolist(),
        "normalized": None if normalized is None else normalized.tolist(),
        "x_correction": None if x_correction is None else x_correction.tolist(),
        "y_correction": None if y_correction is None else y_correction.tolist(),
    }
