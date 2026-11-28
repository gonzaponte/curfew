"""JSON boundary for worker messages; numerical work stays in Python."""

import json
import re
import sys

import numpy as np
import scipy

from . import __version__
from .advanced import bootstrap_parameters, profile_parameter
from .custom import create_custom_model
from .data import Dataset, parse_csv, parse_table
from .diagnostics import residual_diagnostics
from .fitting import fit
from .inference import parameter_inference
from .metrics import metrics
from .models import get_model
from .preview import preview_data
from .suggestions import suggest_models


def _serialize(payload):
    payload["versions"] = {
        "curfew": __version__,
        "python": sys.version.split()[0],
        "numpy": np.__version__,
        "scipy": scipy.__version__,
    }
    return json.dumps(payload, allow_nan=False)


def candidates(request):
    """Expand legacy family selections and independently configured instances."""
    entries = [
        {
            "id": name,
            "name": name,
            "degree": request.get("degree", 2),
            "custom": request.get("custom", {}),
            "label": name,
        }
        for name in request.get("models", [])
    ]
    for entry in entries:
        if entry["name"] == "custom":
            label = entry["custom"].get("name") if isinstance(entry["custom"], dict) else None
            entry["label"] = (
                label.strip()[:80] if isinstance(label, str) and label.strip() else "custom"
            )
    instances = request.get("instances", [])
    if not isinstance(instances, list) or len(instances) > 20:
        raise ValueError("At most 20 additional model instances are supported.")
    seen = {entry["id"] for entry in entries}
    for index, item in enumerate(instances):
        if not isinstance(item, dict):
            raise ValueError("Invalid model instance.")
        identifier = item.get("id")
        if (
            not isinstance(identifier, str)
            or not re.fullmatch(r"candidate-[A-Za-z0-9-]{1,80}", identifier)
            or identifier in seen
        ):
            raise ValueError("Model instance IDs must be unique candidate IDs.")
        seen.add(identifier)
        if item.get("name") not in (
            "linear",
            "polynomial",
            "exponential",
            "logarithmic",
            "power",
            "gaussian",
            "custom",
        ):
            raise ValueError("Unknown instance family.")
        if not isinstance(item.get("label", ""), str) or len(item.get("label", "")) > 80:
            raise ValueError("Model labels must be at most 80 characters.")
        if item.get("enabled", True):
            custom_name = (
                item.get("custom", {}).get("name") if isinstance(item.get("custom"), dict) else None
            )
            fallback = (
                custom_name.strip()[:80]
                if item["name"] == "custom" and isinstance(custom_name, str) and custom_name.strip()
                else f"{item['name']} variant {index + 1}"
            )
            entries.append(item | {"label": item.get("label", "").strip() or fallback})
    return entries


def fit_candidate(data, specification, request):
    name = specification["name"]
    model = name
    initial = None
    if name == "custom":
        custom = specification.get("custom", request.get("custom", {}))
        if not isinstance(custom, dict):
            raise ValueError("Provide a custom function specification.")
        model = create_custom_model(
            custom.get("expression"), custom.get("parameters"), name=custom.get("name")
        )
        initial = custom.get("initial")
    settings = request.get("model_options", {}).get(
        specification["id"], specification.get("options", {})
    )
    if not isinstance(settings, dict):
        raise ValueError("Model options must be an object.")
    degree = specification.get("degree", 2)
    if name == "polynomial":
        model = get_model(name, degree)
    return fit(
        data,
        model,
        degree=degree,
        initial=settings.get("initial", initial),
        bounds=settings.get("bounds"),
        fixed=settings.get("fixed"),
        starts=settings.get("starts", 1),
        loss=settings.get("loss", "linear"),
        f_scale=settings.get("f_scale", 1.0),
    )


def run(payload, progress=None):
    request = json.loads(payload)
    if request.get("action") == "preview":
        return _serialize({"preview": preview_data(request)})
    options = {"has_header": request.get("header", False)}
    uncertainty_mode = request.get("uncertainties", "none")
    if uncertainty_mode not in ("none", "y", "xy"):
        raise ValueError("Uncertainties must be none, y or xy.")
    if request.get("format") == "csv":
        data = parse_csv(
            request["text"],
            **options,
            x_column=request.get("x_column", 0),
            y_column=request.get("y_column", 1),
            sigma_x_column=request.get("sigma_x_column", 2) if uncertainty_mode == "xy" else None,
            sigma_y_column=request.get("sigma_y_column", 3 if uncertainty_mode == "xy" else 2)
            if uncertainty_mode != "none"
            else None,
        )
    else:
        data = parse_table(request["text"], **options, uncertainties=uncertainty_mode)
    correlation = request.get("covariance", {})
    if correlation.get("enabled"):
        try:
            cy = json.loads(correlation.get("y", ""))
            cx = json.loads(correlation["x"]) if correlation.get("x", "").strip() else None
        except (ValueError, TypeError) as error:
            raise ValueError(
                "Provide covariance matrices as JSON arrays; Y covariance is required."
            ) from error
        data = Dataset(
            data.x, data.y, sigma_x=data.sigma_x, sigma_y=data.sigma_y, cov_y=cy, cov_x=cx
        )
    if request.get("action") in ("profile", "bootstrap"):
        specification = next(
            (item for item in candidates(request) if item["id"] == request.get("target_id")), None
        )
        if specification is None:
            raise ValueError("Select an enabled fitted model for advanced inference.")
        result = fit_candidate(data, specification, request)
        settings = request.get("model_options", {}).get(
            specification["id"], specification.get("options", {})
        )
        if request["action"] == "profile":
            options = request.get("profile", {})
            analysis = profile_parameter(
                data,
                result,
                options.get("parameter"),
                options=settings,
                points=options.get("points", 21),
                lower=options.get("lower"),
                upper=options.get("upper"),
                progress=progress,
            )
        else:
            options = request.get("bootstrap", {})
            analysis = bootstrap_parameters(
                data,
                result,
                options=settings,
                repetitions=options.get("repetitions", 200),
                seed=options.get("seed", 0),
                progress=progress,
            )
        analysis.update(
            id=specification["id"], label=specification.get("label", specification["name"])
        )
        return _serialize({"analysis": analysis})
    if request.get("action") == "suggest":
        return _serialize(
            {
                "x": data.x.tolist(),
                "y": data.y.tolist(),
                "cov_x": None if data.cov_x is None else data.cov_x.tolist(),
                "cov_y": None if data.cov_y is None else data.cov_y.tolist(),
                "sigma_x": None if data.sigma_x is None else data.sigma_x.tolist(),
                "sigma_y": None if data.sigma_y is None else data.sigma_y.tolist(),
                "results": [],
                "suggestions": suggest_models(
                    data,
                    validation=request.get("validation", "interleaved"),
                    groups=request.get("validation_groups"),
                    progress=progress,
                ),
            },
        )
    outcomes = []
    specifications = candidates(request)
    for index, specification in enumerate(specifications):
        name = specification["name"]
        item = {"name": name, "id": specification["id"], "label": specification.get("label", name)}
        try:
            result = fit_candidate(data, specification, request)
            grid = np.linspace(float(np.min(data.x)), float(np.max(data.x)), 300)
            item.update(
                equation=result.model.equation,
                diagnostics=residual_diagnostics(data, result),
                inference=parameter_inference(data, result, grid),
                chi2=result.chi2,
                objective=result.objective,
                loss=result.loss,
                f_scale=result.f_scale,
                reduced_chi2=result.reduced_chi2,
                dof=result.dof,
                method=result.method,
                fixed=result.fixed,
                active_bounds=result.active_bounds,
                start_diagnostics=result.start_diagnostics,
                adjusted_x=result.adjusted_x.tolist(),
                adjusted_fitted=result.adjusted_fitted.tolist(),
                parameters=dict(zip(result.model.parameters, result.parameters.tolist())),
                metrics=metrics(data.y, result.fitted),
                warnings=result.warnings,
                fitted=result.fitted.tolist(),
                residuals=(data.y - result.fitted).tolist(),
                curve_x=grid.tolist(),
                curve_y=result.model.evaluate(grid, result.parameters).tolist(),
            )
        except (ValueError, FloatingPointError) as error:
            item["error"] = str(error)
        outcomes.append(item)
        if progress:
            progress(index + 1, len(specifications), "Fitting models")
    return _serialize(
        {
            "x": data.x.tolist(),
            "y": data.y.tolist(),
            "results": outcomes,
            "cov_x": None if data.cov_x is None else data.cov_x.tolist(),
            "cov_y": None if data.cov_y is None else data.cov_y.tolist(),
            "sigma_x": None if data.sigma_x is None else data.sigma_x.tolist(),
            "sigma_y": None if data.sigma_y is None else data.sigma_y.tolist(),
        },
    )
