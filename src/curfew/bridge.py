"""JSON boundary for worker messages; numerical work stays in Python."""

import json

import numpy as np

from .data import parse_csv, parse_table
from .fitting import fit
from .metrics import metrics


def run(payload):
    request = json.loads(payload)
    options = {"has_header": request.get("header", False)}
    if request.get("format") == "csv":
        data = parse_csv(
            request["text"],
            **options,
            x_column=request.get("x_column", 0),
            y_column=request.get("y_column", 1),
        )
    else:
        data = parse_table(request["text"], **options)
    outcomes = []
    for name in request.get("models", []):
        item = {"name": name}
        try:
            result = fit(data, name, degree=request.get("degree", 2))
            grid = np.linspace(float(np.min(data.x)), float(np.max(data.x)), 300)
            item.update(
                equation=result.model.equation,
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
    return json.dumps(
        {"x": data.x.tolist(), "y": data.y.tolist(), "results": outcomes}, allow_nan=False
    )
