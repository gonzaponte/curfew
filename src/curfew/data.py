"""Parse experimental X/Y observations without silently dropping invalid data."""

import csv
import math
from collections.abc import Iterable
from dataclasses import dataclass
from io import StringIO
from itertools import chain

import numpy as np
from numpy.typing import ArrayLike, NDArray


class DataValidationError(ValueError):
    """Input cannot be represented as a finite, nonempty X/Y dataset."""


def _array(values: ArrayLike, label: str) -> NDArray[np.float64]:
    try:
        raw = np.asarray(values)
        if raw.ndim != 1:
            raise DataValidationError(f"{label} must be one-dimensional.")
        if raw.dtype.kind in "bc":
            raise DataValidationError(
                f"{label} must contain real numbers, not booleans or complex values."
            )
        array = np.array(raw, dtype=np.float64, copy=True)
    except (TypeError, ValueError, OverflowError) as error:
        if isinstance(error, DataValidationError):
            raise
        raise DataValidationError(f"{label} must contain real numbers.") from error
    if array.size == 0:
        raise DataValidationError(f"{label} must contain at least one observation.")
    invalid = np.flatnonzero(~np.isfinite(array))
    if invalid.size:
        raise DataValidationError(f"{label} observation {invalid[0] + 1} must be finite.")
    array.setflags(write=False)
    return array


def _covariance(values, size, label):
    if values is None:
        return None
    if size > 500:
        raise DataValidationError("Dense covariance is limited to 500 observations.")
    try:
        raw = np.asarray(values)
        if raw.dtype.kind in "bc":
            raise ValueError("Covariance must be real.")
        matrix = np.array(raw, dtype=float, copy=True)
        if matrix.shape != (size, size) or not np.all(np.isfinite(matrix)):
            raise ValueError("Expected a finite square matrix matching observations.")
        scale = float(np.max(np.abs(matrix)))
        if not np.allclose(matrix, matrix.T, rtol=1e-10, atol=scale * 1e-12):
            raise ValueError("Covariance must be symmetric.")
        np.linalg.cholesky(matrix)
    except (ValueError, TypeError, np.linalg.LinAlgError) as error:
        raise DataValidationError(
            f"{label}: covariance must be real, symmetric positive definite and match the data: {error}"
        ) from error
    matrix.setflags(write=False)
    return matrix


@dataclass(frozen=True, eq=False, init=False)
class Dataset:
    """Independent, read-only float64 arrays in original observation order.

    Duplicate and negative X values are valid here. Model-specific domain and
    sample-size requirements belong to the fitting engine.
    """

    x: NDArray[np.float64]
    y: NDArray[np.float64]

    sigma_x: NDArray[np.float64] | None
    sigma_y: NDArray[np.float64] | None

    cov_x: NDArray[np.float64] | None
    cov_y: NDArray[np.float64] | None

    def __init__(
        self, x: ArrayLike, y: ArrayLike, *, sigma_x=None, sigma_y=None, cov_x=None, cov_y=None
    ):
        x_array = _array(x, "X")
        y_array = _array(y, "Y")
        if x_array.size != y_array.size:
            raise DataValidationError("X and Y must have equal lengths.")
        object.__setattr__(self, "x", x_array)
        object.__setattr__(self, "y", y_array)
        cov_x = _covariance(cov_x, len(x_array), "X")
        cov_y = _covariance(cov_y, len(x_array), "Y")
        if sigma_x is None and cov_x is not None:
            sigma_x = np.sqrt(np.diag(cov_x))
        if sigma_y is None and cov_y is not None:
            sigma_y = np.sqrt(np.diag(cov_y))
        object.__setattr__(self, "cov_x", cov_x)
        object.__setattr__(self, "cov_y", cov_y)
        if sigma_x is not None and sigma_y is None:
            raise DataValidationError("X uncertainties require Y uncertainties as well.")
        for name, values in (("sigma_x", sigma_x), ("sigma_y", sigma_y)):
            array = None if values is None else _array(values, name)
            if array is not None:
                if array.size != x_array.size:
                    raise DataValidationError(f"{name} must have one value per observation.")
                if np.any(array <= 0):
                    raise DataValidationError(
                        f"{name} values must be strictly positive standard deviations."
                    )
            matrix = cov_x if name == "sigma_x" else cov_y
            if matrix is not None and not np.allclose(
                array**2, np.diag(matrix), rtol=1e-6, atol=float(np.max(np.diag(matrix))) * 1e-12
            ):
                raise DataValidationError(f"{name} must match the covariance diagonal.")
            object.__setattr__(self, name, array)


def _text(text: str) -> str:
    if not isinstance(text, str):
        raise DataValidationError("Input must be text; decode file contents before parsing.")
    return text.removeprefix("\ufeff")


def _column(selector: int | str, header: list[str] | None, width: int) -> int:
    if isinstance(selector, str):
        if header is None:
            raise DataValidationError("Column names require has_header=True.")
        name = selector.strip()
        if not name or header.count(name) != 1:
            raise DataValidationError(f"Column name {name!r} must identify exactly one header.")
        return header.index(name)
    if isinstance(selector, bool) or not isinstance(selector, int) or not 0 <= selector < width:
        raise DataValidationError(
            f"Column index {selector!r} must be an integer from 0 to {width - 1}."
        )
    return selector


def _number(cell: str, line: int, column: int, label: str) -> float:
    location = f"Line {line}, column {column + 1} ({label})"
    if not cell.strip():
        raise DataValidationError(f"{location}: missing value.")
    try:
        value = float(cell.strip())
    except ValueError as error:
        raise DataValidationError(f"{location}: expected a real number, got {cell!r}.") from error
    if not math.isfinite(value):
        raise DataValidationError(f"{location}: value must be finite.")
    return value


def _parse(
    rows: Iterable[tuple[int, list[str]]],
    has_header: bool,
    x_column: int | str,
    y_column: int | str,
    sigma_x_column=None,
    sigma_y_column=None,
) -> Dataset:
    rows = iter(rows)
    first = next(rows, None)
    if first is None:
        raise DataValidationError("Input contains no observations.")
    _, first_row = first
    width = len(first_row)
    header = [cell.strip() for cell in first_row] if has_header else None
    x_index = _column(x_column, header, width)
    y_index = _column(y_column, header, width)
    uncertainty_indices = {
        name: _column(selector, header, width)
        for name, selector in (("sigma_x", sigma_x_column), ("sigma_y", sigma_y_column))
        if selector is not None
    }
    if sigma_x_column is not None and sigma_y_column is None:
        raise DataValidationError("X uncertainties require Y uncertainties as well.")
    indices = [x_index, y_index, *uncertainty_indices.values()]
    if len(set(indices)) != len(indices):
        raise DataValidationError("X, Y and uncertainties must select distinct columns.")
    observations = rows if has_header else chain([first], rows)
    x, y = [], []
    uncertainties = {name: [] for name in uncertainty_indices}
    for line, row in observations:
        if len(row) != width:
            raise DataValidationError(f"Line {line}: expected {width} columns, found {len(row)}.")
        x.append(_number(row[x_index], line, x_index, "X"))
        y.append(_number(row[y_index], line, y_index, "Y"))
        for name, column in uncertainty_indices.items():
            value = _number(row[column], line, column, name)
            if value <= 0:
                raise DataValidationError(
                    f"Line {line}, column {column + 1} ({name}): uncertainty must be strictly positive."
                )
            uncertainties[name].append(value)
    if not x:
        raise DataValidationError("Input contains no observations after the header.")
    return Dataset(x, y, **uncertainties)


def parse_table(text: str, *, has_header: bool = False, uncertainties="none") -> Dataset:
    """Parse X/Y and optional uncertainties from tab- or whitespace-separated data.

    uncertainties="y" expects X,Y,sigma_y; "xy" expects X,Y,sigma_x,sigma_y.

    Blank lines are ignored. Tabs preserve empty cells; without tabs, runs of
    whitespace separate columns. Quoting is supported by parse_csv, not here.
    """

    if uncertainties not in ("none", "y", "xy"):
        raise DataValidationError("Uncertainties must be none, y or xy.")
    width = {"none": 2, "y": 3, "xy": 4}[uncertainties]

    def rows():
        for line, content in enumerate(_text(text).splitlines(), start=1):
            if not content.strip():
                continue
            row = content.split("\t") if "\t" in content else content.split()
            if len(row) != width:
                raise DataValidationError(
                    f"Line {line}: expected {width} columns, found {len(row)}."
                )
            yield line, row

    return _parse(
        rows(),
        has_header,
        0,
        1,
        2 if uncertainties == "xy" else None,
        width - 1 if uncertainties != "none" else None,
    )


def parse_csv(
    text: str,
    *,
    has_header: bool = False,
    x_column: int | str = 0,
    y_column: int | str = 1,
    sigma_x_column: int | str | None = None,
    sigma_y_column: int | str | None = None,
) -> Dataset:
    """Parse comma-separated text with explicit header and column selection.

    Selectors are zero-based indices or unique, case-sensitive header names.
    Header names and cell values are trimmed. Extra columns need not be numeric,
    but every record must have the same width. Blank physical lines are ignored;
    quoted empty fields remain missing values. Errors identify a record's first
    physical line, including for quoted multiline records.
    """
    text = _text(text)
    source_lines = StringIO(text, newline=None).readlines()

    def rows():
        reader = csv.reader(StringIO(text, newline=None), strict=True)
        while True:
            line = reader.line_num + 1
            try:
                row = next(reader)
            except StopIteration:
                return
            except csv.Error as error:
                raise DataValidationError(f"Line {line}: malformed CSV: {error}.") from error
            if not "".join(source_lines[line - 1 : reader.line_num]).strip():
                continue
            yield line, row

    return _parse(rows(), has_header, x_column, y_column, sigma_x_column, sigma_y_column)
