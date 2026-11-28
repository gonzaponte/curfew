"""Residual diagnostics computed consistently with the minimized objective."""

import numpy as np


def residual_diagnostics(data, result):
    vertical = data.y - result.fitted
    normalized = None if data.sigma_y is None else vertical / data.sigma_y
    x_correction = None if data.sigma_x is None else (result.adjusted_x - data.x) / data.sigma_x
    y_correction = (
        None if data.sigma_y is None else (result.adjusted_fitted - data.y) / data.sigma_y
    )
    return {
        "vertical": vertical.tolist(),
        "normalized": None if normalized is None else normalized.tolist(),
        "x_correction": None if x_correction is None else x_correction.tolist(),
        "y_correction": None if y_correction is None else y_correction.tolist(),
    }
