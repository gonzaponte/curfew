"""JSON boundary for worker messages; numerical work stays in Python."""

import json
import sys

import numpy as np
import scipy

from . import __version__
from .custom import create_custom_model
from .data import parse_csv, parse_table
from .diagnostics import residual_diagnostics
from .fitting import fit
from .inference import parameter_inference
from .metrics import metrics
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


def run(payload):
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
    if request.get("action") == "suggest":
        return _serialize(
            {
                "x": data.x.tolist(),
                "y": data.y.tolist(),
                "sigma_x": None if data.sigma_x is None else data.sigma_x.tolist(),
                "sigma_y": None if data.sigma_y is None else data.sigma_y.tolist(),
                "results": [],
                "suggestions": suggest_models(
                    data,
                    validation=request.get("validation", "interleaved"),
                    groups=request.get("validation_groups"),
                ),
            },
        )
    outcomes = []
    for name in request.get("models", []):
        item = {"name": name}
        try:
            model = name
            initial = None
            if name == "custom":
                specification = request.get("custom", {})
                if not isinstance(specification, dict):
                    raise ValueError(
                        "Provide a custom expression, parameter names and initial values."
                    )
                model = create_custom_model(
                    specification.get("expression"), specification.get("parameters")
                )
                initial = specification.get("initial")
            settings = request.get("model_options", {}).get(name, {})
            if not isinstance(settings, dict):
                raise ValueError("Model options must be an object.")
            result = fit(
                data,
                model,
                degree=request.get("degree", 2),
                initial=settings.get("initial", initial),
                bounds=settings.get("bounds"),
                fixed=settings.get("fixed"),
                starts=settings.get("starts", 1),
            )
            grid = np.linspace(float(np.min(data.x)), float(np.max(data.x)), 300)
            item.update(
                equation=result.model.equation,
                diagnostics=residual_diagnostics(data, result),
                inference=parameter_inference(data, result, grid),
                chi2=result.chi2,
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
    return _serialize(
        {
            "x": data.x.tolist(),
            "y": data.y.tolist(),
            "results": outcomes,
            "sigma_x": None if data.sigma_x is None else data.sigma_x.tolist(),
            "sigma_y": None if data.sigma_y is None else data.sigma_y.tolist(),
        },
    )
