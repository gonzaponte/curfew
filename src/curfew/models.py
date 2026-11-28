"""Explicit model definitions shared by native Python and the browser."""

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class Model:
    name: str
    parameters: tuple[str, ...]
    equation: str

    def evaluate(self, x, parameters):
        x = np.asarray(x, dtype=float)
        p = np.asarray(parameters, dtype=float)
        if p.shape != (len(self.parameters),) or not np.all(np.isfinite(p)):
            raise ValueError("Incorrect or non-finite model parameters.")
        if not np.all(np.isfinite(x)):
            raise ValueError("X must be finite.")
        if self.name in ("logarithmic", "power") and np.any(x <= 0):
            raise ValueError(f"{self.name} requires X > 0.")
        with np.errstate(over="raise", invalid="raise", divide="raise"):
            if self.name == "linear":
                result = p[0] * x + p[1]
            elif self.name == "polynomial":
                result = np.polynomial.polynomial.polyval(x, p)
            elif self.name == "exponential":
                result = p[0] * np.exp(p[1] * x)
            elif self.name == "logarithmic":
                result = p[0] * np.log(x) + p[1]
            elif self.name == "power":
                result = p[0] * x ** p[1]
            elif self.name == "gaussian":
                if p[2] <= 0:
                    raise ValueError("Gaussian sigma must be positive.")
                result = p[3] + p[0] * np.exp(-0.5 * ((x - p[1]) / p[2]) ** 2)
            else:
                raise ValueError("Unknown model.")
        if not np.all(np.isfinite(result)):
            raise ValueError("Model produced non-finite values.")
        return result


def get_model(name, degree=2):
    """Polynomial coefficients are ordered from constant to highest power."""
    definitions = {
        "linear": (("slope", "intercept"), "y = slope*x + intercept"),
        "exponential": (("amplitude", "rate"), "y = amplitude*exp(rate*x)"),
        "logarithmic": (("scale", "offset"), "y = scale*ln(x) + offset"),
        "power": (("amplitude", "exponent"), "y = amplitude*x^exponent"),
        "gaussian": (
            ("amplitude", "center", "sigma", "baseline"),
            "y = baseline + amplitude*exp(-0.5*((x-center)/sigma)^2)",
        ),
    }
    if name == "polynomial":
        if isinstance(degree, bool) or not isinstance(degree, int) or not 1 <= degree <= 6:
            raise ValueError("Polynomial degree must be an integer from 1 to 6.")
        return Model(
            name,
            tuple(f"c{i}" for i in range(degree + 1)),
            "y = " + " + ".join(f"c{i}*x^{i}" for i in range(degree + 1)),
        )
    if name not in definitions:
        raise ValueError(f"Unknown model: {name}")
    return Model(name, *definitions[name])


MODEL_NAMES = ("linear", "polynomial", "exponential", "logarithmic", "power", "gaussian")
