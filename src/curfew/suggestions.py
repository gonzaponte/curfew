"""Advisory candidate screening with deterministic, X-grouped cross-validation."""

import numpy as np
from scipy.optimize import least_squares
from scipy.sparse import eye, vstack

from .custom import create_custom_model
from .data import Dataset
from .fitting import FitError, fit
from .inference import parameter_inference
from .models import MODEL_NAMES, get_model
from .noise import whitener


def _subset(data, mask):
    return Dataset(
        data.x[mask],
        data.y[mask],
        sigma_x=None if data.sigma_x is None else data.sigma_x[mask],
        sigma_y=None if data.sigma_y is None else data.sigma_y[mask],
        cov_x=None if data.cov_x is None else data.cov_x[np.ix_(mask, mask)],
        cov_y=None if data.cov_y is None else data.cov_y[np.ix_(mask, mask)],
    )


def _loss(model, parameters, data):
    """Score held-out observations with fitted parameters kept fixed."""
    wy = whitener(data, "y")
    wx = whitener(data, "x")
    with np.errstate(over="raise", invalid="raise", divide="raise"):
        if data.sigma_x is None:
            residual = data.y - model.evaluate(data.x, parameters)
            residual = wy(residual)
            return float(np.sum(residual**2))
        n = len(data.x)

        def residuals(delta):
            return np.r_[
                wx(data.sigma_x * delta),
                wy(model.evaluate(data.x + data.sigma_x * delta, parameters) - data.y),
            ]

        lower = np.full(n, -np.inf)
        if model.name in ("power", "logarithmic"):
            lower = (np.finfo(float).eps - data.x) / data.sigma_x
        if model.name == "saturation":
            lower = -data.x / data.sigma_x
        pattern = vstack([eye(n), eye(n)], format="csr")
        optimum = least_squares(
            residuals,
            np.zeros(n),
            bounds=(lower, np.inf),
            jac_sparsity=None if data.cov_x is not None or data.cov_y is not None else pattern,
            max_nfev=300,
            ftol=1e-9,
            xtol=1e-9,
            gtol=1e-9,
        )
        if not optimum.success:
            raise FitError("Held-out X/Y distance did not converge.")
        return float(np.sum(optimum.fun**2))


def validation_folds(data, strategy="interleaved", groups=None):
    _, ids = np.unique(data.x, return_inverse=True)
    if strategy == "grouped":
        if (
            not isinstance(groups, (list, tuple))
            or len(groups) != len(data.x)
            or not all(isinstance(value, str) and value.strip() for value in groups)
        ):
            raise ValueError("Provide one nonempty group label per observation.")
        _, ids = np.unique(groups, return_inverse=True)
        if len(np.unique(ids)) < 3:
            raise ValueError("Grouped validation needs at least three groups.")
    if strategy in ("interleaved", "grouped"):
        return [(ids % 3 != fold, ids % 3 == fold) for fold in range(3)]
    if strategy not in ("blocked", "forward"):
        raise ValueError("Validation must be interleaved, blocked, forward or grouped.")
    blocks = np.array_split(np.unique(ids), 4 if strategy == "forward" else 3)
    if strategy == "blocked":
        return [(~np.isin(ids, block), np.isin(ids, block)) for block in blocks]
    return [
        (np.isin(ids, np.concatenate(blocks[:index])), np.isin(ids, blocks[index]))
        for index in range(1, 4)
    ]


def suggest_models(data: Dataset, *, validation="interleaved", groups=None, progress=None):
    """Return up to five built-in families; never mutate data or choose a winner.

    Test the built-in families, using degree two for the polynomial. Hold out
    every third distinct X group so duplicate X observations never cross folds.
    Candidates must converge on all folds and the full dataset. Cross-validation
    is a screening aid within the observed X range, not evidence of causation or
    a guarantee of extrapolation or independent-test performance.
    """
    unique = np.unique(data.x)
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
        "note": "Advisory only. Weak candidates are withheld; fold variation is descriptive, not a confidence interval. Three-fold screening within the observed X range; scores are not model probabilities or extrapolation guarantees. Simpler models are preferred when scores differ by at most 1%.",
    }
    if np.ptp(data.y) == 0:
        response["note"] = (
            "Y is constant. Try a constant custom function, c, rather than inferring a curve family."
        )
        return response
    folds = validation_folds(data, validation, groups)
    for training, test in folds:
        for matrix in [data.cov_x, data.cov_y]:
            if matrix is not None and np.any(
                np.abs(matrix[np.ix_(training, test)]) > float(np.max(np.diag(matrix))) * 1e-12
            ):
                raise ValueError(
                    "Cross-fold correlated errors would leak information. Use independent experimental groups with block covariance, or fit manually."
                )
    response["validation"] = validation
    tested = sum(int(np.sum(test)) for _, test in folds)
    constant = create_custom_model("c", ["c"])
    baseline_loss = 0.0
    for training, test in folds:
        train = _subset(data, training)
        whiten = whitener(train, "y")
        ones = whiten(np.ones(len(train.y)))
        target = whiten(train.y)
        mean = float(np.dot(ones, target) / np.dot(ones, ones))
        baseline_loss += _loss(constant, [mean], _subset(data, test))
    baseline_score = baseline_loss / tested
    response["baseline_score"] = baseline_score
    candidates = []
    for index, name in enumerate(MODEL_NAMES):
        if progress:
            progress(index, len(MODEL_NAMES), "Screening model families")
        try:
            if name in ("power", "logarithmic") and np.any(data.x <= 0):
                raise FitError("Requires all X > 0.")
            model = get_model(name, degree=2)
            loss = 0.0
            notes = []
            fold_scores = []
            for training, held_out in folds:
                trained = fit(_subset(data, training), name, degree=2, max_evaluations=2000)
                notes.extend(trained.warnings)
                fold_loss = _loss(model, trained.parameters, _subset(data, held_out))
                loss += fold_loss
                fold_scores.append(fold_loss / int(np.sum(held_out)))
            full = fit(data, name, degree=2, max_evaluations=2000)
            model.evaluate(
                np.linspace(float(np.min(data.x)), float(np.max(data.x)), 300), full.parameters
            )
            notes.extend(full.warnings)
            inference = parameter_inference(data, full)
            if not inference["identifiable"]:
                raise FitError("Parameters are poorly identified on the full dataset.")
            score = loss / tested
            if not np.isfinite(score):
                raise FitError("Held-out score is non-finite.")
            candidates.append(
                {
                    "name": name,
                    "degree": 2 if name == "polynomial" else None,
                    "equation": model.equation,
                    "parameter_count": len(model.parameters),
                    "score": score,
                    "fold_scores": fold_scores,
                    "score_spread": float(np.std(fold_scores, ddof=1)),
                    "warnings": list(dict.fromkeys(notes)),
                }
            )
        except (ValueError, FloatingPointError) as error:
            response["skipped"].append({"name": name, "reason": str(error)})
    if progress:
        progress(len(MODEL_NAMES), len(MODEL_NAMES), "Screening model families")
    scale = np.max(np.abs(data.y if data.sigma_y is None else data.y / data.sigma_y))
    numerical_floor = float((100 * np.finfo(float).eps * scale) ** 2)
    if candidates:
        best = min(item["score"] for item in candidates)
        threshold = best + 0.25 * max(baseline_score - best, 0) + numerical_floor
        eligible = []
        for item in candidates:
            if item["score"] >= baseline_score * 0.9 or item["score"] > threshold:
                response["skipped"].append(
                    {
                        "name": item["name"],
                        "reason": "Held-out performance is weak relative to the constant baseline or leading candidates.",
                    }
                )
            else:
                eligible.append(item)
        candidates = eligible
    while candidates and len(response["items"]) < 5:
        best = min(item["score"] for item in candidates)
        near = [item for item in candidates if item["score"] <= best * 1.01 + numerical_floor]
        chosen = min(near, key=lambda item: (item["parameter_count"], item["score"], item["name"]))
        response["items"].append(chosen)
        candidates.remove(chosen)
    if not response["items"]:
        response["note"] = (
            "No candidates passed the screening criteria. Review skipped models or fit manually; more informative data may be needed."
        )
    return response
