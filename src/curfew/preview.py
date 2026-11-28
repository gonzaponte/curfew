"""Lossless tabular preview with cell-level validation before fitting."""

import csv
from io import StringIO

from .data import DataValidationError, _column, _number, _text


def preview_data(request):
    text = _text(request.get("text", ""))
    records = []
    if request.get("format") == "csv":
        reader = csv.reader(StringIO(text, newline=None), strict=True)
        source = StringIO(text, newline=None).readlines()
        while True:
            line = reader.line_num + 1
            try:
                row = next(reader)
            except StopIteration:
                break
            except csv.Error as error:
                raise DataValidationError(f"Line {line}: malformed CSV: {error}") from error
            if "".join(source[line - 1 : reader.line_num]).strip():
                records.append((line, row))
    else:
        records = [
            (i, line.split("\t") if "\t" in line else line.split())
            for i, line in enumerate(text.splitlines(), 1)
            if line.strip()
        ]
    if not records:
        raise DataValidationError("Input contains no rows.")
    header = bool(request.get("header", False))
    first = records[0][1]
    headers = first if header else [f"Column {i}" for i in range(len(first))]
    rows = records[1:] if header else records
    width = len(headers)
    mode = request.get("uncertainties", "none")
    if mode not in ("none", "y", "xy"):
        raise DataValidationError("Unknown uncertainty mode.")
    if request.get("format") == "csv":
        selectors = {"X": request.get("x_column", 0), "Y": request.get("y_column", 1)}
        if mode == "xy":
            selectors["sigma_x"] = request.get("sigma_x_column", 2)
        if mode != "none":
            selectors["sigma_y"] = request.get("sigma_y_column", 3 if mode == "xy" else 2)
        roles = {
            name: _column(selector, [v.strip() for v in headers] if header else None, width)
            for name, selector in selectors.items()
        }
    else:
        required = {"none": 2, "y": 3, "xy": 4}[mode]
        if width != required:
            raise DataValidationError(f"Expected {required} columns, found {width}.")
        roles = {"X": 0, "Y": 1}
        if mode == "xy":
            roles["sigma_x"] = 2
        if mode != "none":
            roles["sigma_y"] = required - 1
    if len(set(roles.values())) != len(roles):
        raise DataValidationError("Data and uncertainty columns must be distinct.")
    errors = []
    for index, (line, row) in enumerate(rows):
        if len(row) != width:
            errors.append(
                {
                    "row": index,
                    "column": None,
                    "message": f"Line {line}: expected {width} columns, found {len(row)}.",
                }
            )
        for role, column in roles.items():
            try:
                value = _number(row[column] if column < len(row) else "", line, column, role)
                if role.startswith("sigma") and value <= 0:
                    raise DataValidationError(
                        f"Line {line}, column {column + 1}: uncertainty must be positive."
                    )
            except ValueError as error:
                errors.append({"row": index, "column": column, "message": str(error)})
    return {
        "headers": headers,
        "has_header": header,
        "rows": [row for _, row in rows],
        "line_numbers": [line for line, _ in rows],
        "roles": roles,
        "errors": errors,
    }
