"""Unweighted and uncertainty-aware least-squares fitting with explicit convergence diagnostics."""

import warnings
from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import OptimizeWarning, curve_fit, least_squares
from scipy.sparse import lil_matrix

from .data import Dataset
from .models import Model, get_model, intrinsic_bounds
from .noise import whitener


class FitError(ValueError):
    """A model could not be estimated reliably for the supplied observations."""


@dataclass
class FitResult:
    model: Model
    parameters: np.ndarray
    fitted: np.ndarray
    warnings: list[str]
    chi2: float
    reduced_chi2: float
    dof: int
    method: str
    adjusted_x: np.ndarray
    adjusted_fitted: np.ndarray
    fixed: dict = field(default_factory=dict)
    active_bounds: list = field(default_factory=list)
    start_diagnostics: list = field(default_factory=list)
    fit_options: dict = field(default_factory=dict)
    objective: float | None = None
    loss: str = "linear"
    f_scale: float = 1.0


def _initial(model, x, y):
    order = np.argsort(x)
    xs, ys = x[order], y[order]
    span = float(np.ptp(x)) or 1.0
    if model.name in ("gaussian", "lorentzian"):
        baseline = float(np.median(np.r_[ys[: max(1, len(y) // 10)], ys[-max(1, len(y) // 10) :]]))
        index = int(np.argmax(np.abs(y - baseline)))
        amplitude = float(y[index] - baseline) or 1.0
        half = np.abs(y - baseline) >= abs(amplitude) / 2
        width = float(np.ptp(x[half])) / 2 if np.sum(half) > 1 else span / 10
        if model.name == "gaussian":
            width /= np.sqrt(2 * np.log(2))
        return [amplitude, float(x[index]), max(width, span / 1000), baseline]
    if model.name == "sigmoid":
        size = max(1, len(x) // 8)
        baseline, top = float(np.mean(ys[:size])), float(np.mean(ys[-size:]))
        amplitude = top - baseline
        center = float(xs[np.argmin(np.abs(ys - (baseline + amplitude / 2)))])
        return [amplitude or 1, center, span / 8, baseline]
    if model.name == "decay":
        baseline = float(ys[-1])
        tau = span / 3
        amplitude = float((ys[0] - baseline) * np.exp(np.clip(xs[0] / tau, -100, 100)))
        return [amplitude or 1, tau, baseline]
    if model.name == "saturation":
        baseline = float(ys[0])
        return [float(ys[-1] - baseline) or 1, max(float(np.median(xs)), span / 10), baseline]
    if model.name == "damped_oscillation":
        unique, inverse = np.unique(xs, return_inverse=True)
        averaged = np.bincount(inverse, weights=ys) / np.bincount(inverse)
        grid = np.linspace(unique[0], unique[-1], max(len(unique), 8))
        values = np.interp(grid, unique, averaged)
        spectrum = np.abs(np.fft.rfft(values - np.mean(values)))
        frequency = float(
            np.fft.rfftfreq(len(grid), grid[1] - grid[0])[1 + np.argmax(spectrum[1:])]
        )
        rate = 1 / span
        envelope = np.exp(-rate * (x - np.min(x)))
        angle = 2 * np.pi * frequency * x
        coefficients = np.linalg.lstsq(
            np.column_stack([envelope * np.cos(angle), envelope * np.sin(angle), np.ones_like(x)]),
            y,
            rcond=None,
        )[0]
        amplitude = float(
            np.hypot(*coefficients[:2]) * np.exp(np.clip(rate * np.min(x), -100, 100))
        )
        return [
            amplitude,
            rate,
            frequency,
            float(np.arctan2(-coefficients[1], coefficients[0])),
            float(coefficients[2]),
        ]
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


def _fit_once(
    data: Dataset,
    name: str | Model,
    *,
    degree=2,
    initial=None,
    max_evaluations=10000,
    parameter_bounds=None,
    loss="linear",
    f_scale=1.0,
):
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
    wy = whitener(data, "y")
    wx = whitener(data, "x")
    notes = []
    adjusted_x = x.copy()
    method = "Unweighted (unit σy)" if data.sigma_y is None else "Y-weighted least squares"
    try:
        if data.sigma_x is not None:
            seed = _fit_once(
                Dataset(x, y, sigma_y=data.sigma_y, cov_y=data.cov_y),
                model,
                degree=degree,
                initial=initial,
                max_evaluations=max_evaluations,
                parameter_bounds=parameter_bounds,
                loss=loss,
                f_scale=f_scale,
            )
            notes.extend(seed.warnings)
            n = len(x)

            def residuals(vector):
                delta = vector[count:]
                adjusted = x + data.sigma_x * delta
                return np.concatenate(
                    [wx(data.sigma_x * delta), wy(model.evaluate(adjusted, vector[:count]) - y)]
                )

            lower, upper = np.full(count + n, -np.inf), np.full(count + n, np.inf)
            lower[:count], upper[:count] = intrinsic_bounds(model)
            if getattr(model, "source", model).name in ("power", "logarithmic"):
                lower[count:] = (np.finfo(float).eps - x) / data.sigma_x
            if getattr(model, "source", model).name == "saturation":
                lower[count:] = -x / data.sigma_x
            if parameter_bounds is not None:
                lower[:count], upper[:count] = parameter_bounds
            sparsity = lil_matrix((2 * n, count + n), dtype=int)
            sparsity[np.arange(n), count + np.arange(n)] = 1
            sparsity[n:, :count] = 1
            sparsity[n + np.arange(n), count + np.arange(n)] = 1
            optimum = least_squares(
                residuals,
                np.r_[seed.parameters, np.zeros(n)],
                loss=loss,
                f_scale=f_scale,
                bounds=(lower, upper),
                jac_sparsity=None
                if data.cov_x is not None or data.cov_y is not None
                else sparsity.tocsr(),
                x_scale="jac",
                max_nfev=max_evaluations,
                ftol=1e-10,
                xtol=1e-10,
                gtol=1e-10,
            )
            if not optimum.success:
                raise FitError(f"X/Y fit did not converge: {optimum.message}")
            parameters = optimum.x[:count]
            adjusted_x = x + data.sigma_x * optimum.x[count:]
            method = "X/Y errors-in-variables"
        elif count == 0:
            parameters = np.empty(0)
        elif name in ("linear", "polynomial", "logarithmic"):
            if name == "logarithmic":
                model.evaluate(x, [1, 0])
                design = np.column_stack([np.log(x), np.ones_like(x)])
            elif name == "linear":
                design = np.column_stack([x, np.ones_like(x)])
            else:
                design = np.polynomial.polynomial.polyvander(x, degree)
            target = y
            if data.sigma_y is not None:
                design = wy(design)
                target = wy(y)
            column_scale = np.linalg.norm(design, axis=0)
            if np.any(column_scale == 0) or not np.all(np.isfinite(column_scale)):
                raise FitError("A design column has zero or non-finite scale.")
            parameters, _, rank, singular = np.linalg.lstsq(
                design / column_scale, target, rcond=None
            )
            parameters = parameters / column_scale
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
            lower, upper = intrinsic_bounds(model)
            if parameter_bounds is not None:
                lower, upper = parameter_bounds
            if loss != "linear":
                optimum = least_squares(
                    lambda p: wy(model.evaluate(x, p) - y),
                    guess,
                    bounds=(lower, upper),
                    loss=loss,
                    f_scale=f_scale,
                    x_scale="jac",
                    max_nfev=max_evaluations,
                )
                if not optimum.success:
                    raise FitError("Robust fit did not converge: " + optimum.message)
                parameters = optimum.x
            else:
                with warnings.catch_warnings(record=True) as captured:
                    warnings.simplefilter("always", OptimizeWarning)
                    parameters, _ = curve_fit(
                        lambda values, *p: model.evaluate(values, p),
                        x,
                        y,
                        p0=guess,
                        method="trf",
                        x_scale="jac",
                        sigma=data.cov_y if data.cov_y is not None else data.sigma_y,
                        absolute_sigma=data.sigma_y is not None,
                        bounds=(lower, upper),
                        maxfev=max_evaluations,
                    )
                notes.extend(str(item.message) for item in captured)
        fitted = model.evaluate(x, parameters)
        adjusted_fitted = model.evaluate(adjusted_x, parameters)
        with np.errstate(over="raise", invalid="raise", divide="raise"):
            weighted_y = wy(y - adjusted_fitted)
            chi2 = float(np.sum(weighted_y**2))
            if data.sigma_x is not None:
                chi2 += float(np.sum(wx(adjusted_x - x) ** 2))
        if not np.isfinite(chi2):
            raise FitError("Chi-square is non-finite; rescale the data.")
    except (ValueError, RuntimeError, FloatingPointError, np.linalg.LinAlgError) as error:
        raise FitError(f"{name} fit failed: {error}") from error
    result = FitResult(
        model,
        parameters,
        fitted,
        notes,
        chi2,
        chi2 / (len(x) - count),
        len(x) - count,
        method,
        adjusted_x,
        adjusted_fitted,
    )

    components = weighted_y
    if data.sigma_x is not None:
        components = np.r_[components, wx(adjusted_x - x)]
    result.objective = loss_objective(components, loss, f_scale)
    if data.cov_y is not None or data.cov_x is not None:
        result.method += " · correlated errors"
    result.loss = loss
    result.f_scale = f_scale
    if loss != "linear":
        result.method += f" · {loss} (χ² diagnostic only)"
    return result


def loss_objective(residuals, loss="linear", f_scale=1.0):
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        if loss == "linear":
            return float(np.sum(np.asarray(residuals) ** 2))
        z = (np.asarray(residuals) / f_scale) ** 2
        rho = (
            z
            if loss == "linear"
            else np.where(z <= 1, z, 2 * np.sqrt(z) - 1)
            if loss == "huber"
            else 2 * z / (np.sqrt(1 + z) + 1)
        )
        value = float(f_scale**2 * np.sum(rho))
    if not np.isfinite(value):
        raise FitError("Loss objective is non-finite.")
    return value


@dataclass(frozen=True)
class _ConfiguredModel(Model):
    source: Model
    template: np.ndarray
    indices: tuple

    def expand(self, parameters):
        values = self.template.copy()
        values[list(self.indices)] = parameters
        return values

    def evaluate(self, x, parameters):
        return self.source.evaluate(x, self.expand(parameters))


def fit(
    data: Dataset,
    name: str | Model,
    *,
    degree=2,
    initial=None,
    max_evaluations=10000,
    bounds=None,
    fixed=None,
    starts=1,
    loss="linear",
    f_scale=1.0,
):
    """Fit with optional named bounds, fixed values and deterministic multistart."""
    if isinstance(starts, bool) or not isinstance(starts, int) or not 1 <= starts <= 8:
        raise FitError("Starting points must be an integer from 1 to 8.")
    if (
        loss not in ("linear", "huber", "soft_l1")
        or not np.isfinite(float(f_scale))
        or float(f_scale) <= 0
    ):
        raise FitError("Choose linear, huber or soft_l1 loss and a positive finite loss scale.")
    f_scale = float(f_scale)
    model = get_model(name, degree) if isinstance(name, str) else name
    if (
        loss == "linear"
        and not bounds
        and not fixed
        and starts == 1
        and not isinstance(initial, dict)
    ):
        result = _fit_once(
            data, model, degree=degree, initial=initial, max_evaluations=max_evaluations
        )
        result.fit_options = {
            "loss": loss,
            "f_scale": f_scale,
            "degree": degree,
            "bounds": bounds,
            "fixed": fixed or {},
            "starts": starts,
        }
        result.start_diagnostics = [
            {
                "start": 1,
                "chi2": result.chi2,
                "error": None,
                "parameters": dict(zip(model.parameters, result.parameters.tolist())),
            }
        ]
        return result
    bounds = {} if bounds is None else bounds
    fixed = {} if fixed is None else fixed
    if not isinstance(bounds, dict) or not isinstance(fixed, dict):
        raise FitError("Bounds and fixed values must be mappings keyed by parameter name.")
    names = model.parameters
    if (set(bounds) | set(fixed)) - set(names):
        raise FitError("Unknown parameter in bounds or fixed values.")
    if isinstance(initial, dict) and set(initial) - set(names):
        raise FitError("Unknown parameter in initial values.")
    try:
        if initial is None or isinstance(initial, dict):
            try:
                guess = _fit_once(
                    data, model, degree=degree, max_evaluations=max_evaluations
                ).parameters
            except (ValueError, FloatingPointError):
                guess = np.asarray(_initial(model, data.x, data.y), dtype=float)
            if isinstance(initial, dict):
                for key, value in initial.items():
                    guess[names.index(key)] = float(value)
        else:
            guess = np.asarray(initial, dtype=float).copy()
        if guess.shape != (len(names),) or not np.all(np.isfinite(guess)):
            raise FitError("Provide one finite initial value per parameter.")
        lower, upper = intrinsic_bounds(model)
        for key, pair in bounds.items():
            if not isinstance(pair, (list, tuple)) or len(pair) != 2:
                raise FitError("Each bound must contain a lower and upper value (or null).")
            i = names.index(key)
            lo, hi = pair
            if lo is not None:
                if not np.isfinite(float(lo)):
                    raise FitError("Bounds must be finite or null.")
                lower[i] = max(lower[i], float(lo))
            if hi is not None:
                if not np.isfinite(float(hi)):
                    raise FitError("Bounds must be finite or null.")
                upper[i] = float(hi)
        if np.any(lower >= upper):
            raise FitError(
                "Each lower bound must be below its upper bound; use Fixed for exact values."
            )
        for key, value in fixed.items():
            guess[names.index(key)] = float(value)
        if not np.all(np.isfinite(guess)):
            raise FitError("Fixed values must be finite.")
        for i, key in enumerate(names):
            if guess[i] < lower[i] or guess[i] > upper[i]:
                if key in fixed or initial is not None:
                    raise FitError(f"{key} initial/fixed value is outside its bounds.")
                if np.isfinite(lower[i]) and np.isfinite(upper[i]):
                    guess[i] = (lower[i] + upper[i]) / 2
                elif np.isfinite(lower[i]):
                    guess[i] = lower[i] + 1
                else:
                    guess[i] = upper[i] - 1
        indices = tuple(i for i, key in enumerate(names) if key not in fixed)
        configured = _ConfiguredModel(
            "configured", tuple(names[i] for i in indices), model.equation, model, guess, indices
        )
        lo, hi = lower[list(indices)], upper[list(indices)]
        rng = np.random.default_rng(0)
        results = []
        attempts = []
        for attempt in range(starts):
            seed = guess[list(indices)].copy()
            if attempt:
                seed += rng.normal(size=len(seed)) * np.maximum(np.abs(seed), 1.0)
                for i in range(len(seed)):
                    if np.isfinite(lo[i]):
                        seed[i] = max(seed[i], lo[i] + 1e-8 * max(abs(lo[i]), 1))
                    if np.isfinite(hi[i]):
                        seed[i] = min(seed[i], hi[i] - 1e-8 * max(abs(hi[i]), 1))
            try:
                candidate = _fit_once(
                    data,
                    configured,
                    initial=seed,
                    max_evaluations=max_evaluations,
                    parameter_bounds=(lo, hi),
                    loss=loss,
                    f_scale=f_scale,
                )
                candidate.parameters = configured.expand(candidate.parameters)
                candidate.model = model
                candidate.fixed = dict(fixed)
                candidate.active_bounds = [
                    key
                    for i, key in enumerate(names)
                    if key not in fixed
                    and (
                        (
                            np.isfinite(lower[i])
                            and abs(candidate.parameters[i] - lower[i])
                            < 1e-7 * max(abs(candidate.parameters[i]), abs(lower[i]), 1e-8)
                        )
                        or (
                            np.isfinite(upper[i])
                            and abs(candidate.parameters[i] - upper[i])
                            < 1e-7 * max(abs(candidate.parameters[i]), abs(upper[i]), 1e-8)
                        )
                    )
                ]
                results.append(candidate)
                attempts.append(
                    {
                        "start": attempt + 1,
                        "chi2": candidate.chi2,
                        "objective": candidate.objective,
                        "error": None,
                        "parameters": dict(zip(names, candidate.parameters.tolist())),
                    }
                )
            except (ValueError, FloatingPointError) as error:
                attempts.append({"start": attempt + 1, "chi2": None, "error": str(error)})
        if not results:
            raise FitError("All starting points failed: " + attempts[0]["error"])
        result = min(results, key=lambda item: item.objective)
        result.start_diagnostics = attempts
        result.fit_options = {
            "loss": loss,
            "f_scale": f_scale,
            "degree": degree,
            "bounds": bounds,
            "fixed": fixed,
            "starts": starts,
        }
        response_scale = float(
            np.max(np.abs(data.y if data.sigma_y is None else data.y / data.sigma_y))
        )
        tolerance = max(
            0.01 * result.objective,
            float((100 * np.finfo(float).eps * response_scale) ** 2 * len(data.x)),
        )
        if (
            len(results) > 1
            and max(item.objective for item in results) > result.objective + tolerance
        ):
            result.warnings.append(
                "Different starting points reached different objective values; inspect the start diagnostics."
            )
        if any(
            other.objective <= result.objective + tolerance
            and np.linalg.norm(
                (other.parameters - result.parameters) / np.maximum(np.abs(result.parameters), 1)
            )
            > 0.05
            for other in results
        ):
            result.warnings.append(
                "Similar objective values were reached with different parameter values; inspect identifiability and start outcomes."
            )
        return result
    except (TypeError, ValueError, OverflowError) as error:
        raise FitError(str(error)) from error
