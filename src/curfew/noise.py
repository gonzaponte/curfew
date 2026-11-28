"""Covariance whitening and marginal-error utilities."""

import numpy as np
from scipy.linalg import solve_triangular


def whitener(data, axis="y"):
    covariance = getattr(data, "cov_" + axis)
    sigma = getattr(data, "sigma_" + axis)
    if covariance is not None:
        factor = np.linalg.cholesky(covariance)
        return lambda values: solve_triangular(
            factor, np.asarray(values), lower=True, check_finite=True
        )
    if sigma is None:
        return lambda values: np.asarray(values)
    return lambda values: np.asarray(values) / (sigma if np.ndim(values) == 1 else sigma[:, None])


def covariance(data, axis="y"):
    value = getattr(data, "cov_" + axis)
    return value if value is not None else np.diag(getattr(data, "sigma_" + axis) ** 2)
