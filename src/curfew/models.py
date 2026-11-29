"""Explicit model definitions shared by native Python and the browser."""

from dataclasses import dataclass

import numpy as np
from scipy.special import expit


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
        if self.name == "saturation" and np.any(x < 0):
            raise ValueError("Saturation requires X >= 0.")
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
            elif self.name == "sigmoid":
                if p[2] <= 0:
                    raise ValueError("Sigmoid width must be positive.")
                result = p[3] + p[0] * expit((x - p[1]) / p[2])
            elif self.name == "lorentzian":
                if p[2] <= 0:
                    raise ValueError("Lorentzian gamma must be positive.")
                result = p[3] + p[0] / (1 + ((x - p[1]) / p[2]) ** 2)
            elif self.name == "decay":
                if p[1] <= 0:
                    raise ValueError("Decay tau must be positive.")
                result = p[2] + p[0] * np.exp(-x / p[1])
            elif self.name == "saturation":
                if p[1] <= 0:
                    raise ValueError("Half saturation must be positive.")
                result = p[2] + p[0] * x / (p[1] + x)
            elif self.name == "damped_oscillation":
                if p[0] < 0 or p[1] < 0 or p[2] <= 0:
                    raise ValueError(
                        "Damped oscillation requires nonnegative amplitude/decay rate and positive frequency."
                    )
                result = p[4] + p[0] * np.exp(-p[1] * x) * np.cos(2 * np.pi * p[2] * x + p[3])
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
        "sigmoid": (
            ("amplitude", "center", "width", "baseline"),
            "y = baseline + amplitude*expit((x-center)/width)",
        ),
        "lorentzian": (
            ("amplitude", "center", "gamma", "baseline"),
            "y = baseline + amplitude/(1+((x-center)/gamma)^2)",
        ),
        "decay": (("amplitude", "tau", "baseline"), "y = baseline + amplitude*exp(-x/tau)"),
        "saturation": (
            ("amplitude", "half_saturation", "baseline"),
            "y = baseline + amplitude*x/(half_saturation+x)",
        ),
        "damped_oscillation": (
            ("amplitude", "decay_rate", "frequency", "phase", "baseline"),
            "y = baseline + amplitude*exp(-decay_rate*x)*cos(2*pi*frequency*x+phase)",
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


MODEL_NAMES = (
    "linear",
    "polynomial",
    "exponential",
    "logarithmic",
    "power",
    "gaussian",
    "sigmoid",
    "lorentzian",
    "decay",
    "saturation",
    "damped_oscillation",
)


def intrinsic_bounds(model):
    """Physical parameter restrictions, shared by every fitting path."""
    lower = np.full(len(model.parameters), -np.inf)
    positive = {
        "gaussian": ("sigma",),
        "sigmoid": ("width",),
        "lorentzian": ("gamma",),
        "decay": ("tau",),
        "saturation": ("half_saturation",),
        "damped_oscillation": ("frequency",),
    }
    nonnegative = {"damped_oscillation": ("amplitude", "decay_rate")}
    for parameter in positive.get(model.name, ()):
        lower[model.parameters.index(parameter)] = (
            np.finfo(float).eps if model.name == "gaussian" else np.finfo(float).tiny
        )
    for parameter in nonnegative.get(model.name, ()):
        lower[model.parameters.index(parameter)] = 0.0
    return lower, np.full(len(model.parameters), np.inf)


MODEL_LABELS = {"decay": "Exponential decay", "damped_oscillation": "Damped oscillation"}
