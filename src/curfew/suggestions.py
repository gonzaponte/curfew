"""Advisory candidate screening with deterministic, X-grouped cross-validation."""

import numpy as np
from scipy.optimize import least_squares
from scipy.sparse import eye, vstack

from .data import Dataset
from .fitting import FitError, fit
from .models import MODEL_NAMES, get_model


def _subset(data, mask):
    return Dataset(
        data.x[mask],
        data.y[mask],
        sigma_x=None if data.sigma_x is None else data.sigma_x[mask],
        sigma_y=None if data.sigma_y is None else data.sigma_y[mask],
    )


def _loss(model, parameters, data):
    """Score held-out observations with fitted parameters kept fixed."""
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        if data.sigma_x is None:
            residual = data.y - model.evaluate(data.x, parameters)
            if data.sigma_y is not None:
                residual = residual / data.sigma_y
            return float(np.sum(residual**2))
        n = len(data.x)

        def residuals(delta):
            return np.r_[
                delta,
                (model.evaluate(data.x + data.sigma_x * delta, parameters) - data.y) / data.sigma_y,
            ]

        lower = np.full(n, -np.inf)
        if model.name in ("power", "logarithmic"):
            lower = (np.finfo(float).eps - data.x) / data.sigma_x
        pattern = vstack([eye(n), eye(n)], format="csr")
        optimum = least_squares(
            residuals,
            np.zeros(n),
            bounds=(lower, np.inf),
            jac_sparsity=pattern,
            max_nfev=300,
            ftol=1e-9,
            xtol=1e-9,
            gtol=1e-9,
        )
        if not optimum.success:
            raise FitError("Held-out X/Y distance did not converge.")
        return float(np.sum(optimum.fun**2))


def suggest_models(data: Dataset):
    """Return up to three built-in families; never mutate data or choose a winner.

    Test the six built-in families, using degree two for the polynomial. Hold out
    every third distinct X group so duplicate X observations never cross folds.
    Candidates must converge on all folds and the full dataset. Cross-validation
    is a screening aid within the observed X range, not evidence of causation or
    a guarantee of extrapolation or independent-test performance.
    """
    unique, groups = np.unique(data.x, return_inverse=True)
    if len(data.x) < 9 or len(unique) < 6:
        raise ValueError(
            "Suggestions need at least 9 observations and 6 distinct X values. You can still fit models manually."
        )
    score_label = (
        "Mean held-out squared Y residual"
        if data.sigma_y is None
        else "Mean held-out normalized squared Y residual"
        if data.sigma_x is None
        else "Mean held-out normalized X/Y distance"
    )
    response = {
        "items": [],
        "skipped": [],
        "score_label": score_label,
        "folds": 3,
        "note": "Advisory only. Three-fold screening within the observed X range; scores are not model probabilities or extrapolation guarantees. Simpler models are preferred when scores differ by at most 1%.",
    }
    if np.ptp(data.y) == 0:
        response["note"] = (
            "Y is constant. Try a constant custom function, c, rather than inferring a curve family."
        )
        return response
    candidates = []
    for name in MODEL_NAMES:
        try:
            if name in ("power", "logarithmic") and np.any(data.x <= 0):
                raise FitError("Requires all X > 0.")
            model = get_model(name, degree=2)
            loss = 0.0
            notes = []
            for fold in range(3):
                held_out = groups % 3 == fold
                trained = fit(_subset(data, ~held_out), name, degree=2, max_evaluations=2000)
                notes.extend(trained.warnings)
                loss += _loss(model, trained.parameters, _subset(data, held_out))
            full = fit(data, name, degree=2, max_evaluations=2000)
            model.evaluate(
                np.linspace(float(np.min(data.x)), float(np.max(data.x)), 300), full.parameters
            )
            notes.extend(full.warnings)
            score = loss / len(data.x)
            if not np.isfinite(score):
                raise FitError("Held-out score is non-finite.")
            candidates.append(
                {
                    "name": name,
                    "degree": 2 if name == "polynomial" else None,
                    "equation": model.equation,
                    "parameter_count": len(model.parameters),
                    "score": score,
                    "warnings": list(dict.fromkeys(notes)),
                }
            )
        except (ValueError, FloatingPointError) as error:
            response["skipped"].append({"name": name, "reason": str(error)})
    scale = np.max(np.abs(data.y if data.sigma_y is None else data.y / data.sigma_y))
    numerical_floor = float((100 * np.finfo(float).eps * scale) ** 2)
    while candidates and len(response["items"]) < 3:
        best = min(item["score"] for item in candidates)
        near = [item for item in candidates if item["score"] <= best * 1.01 + numerical_floor]
        chosen = min(near, key=lambda item: (item["parameter_count"], item["score"], item["name"]))
        response["items"].append(chosen)
        candidates.remove(chosen)
    if not response["items"]:
        response["note"] = (
            "No candidates completed cross-validation. Review the skipped-model explanations or fit a model manually."
        )
    return response
