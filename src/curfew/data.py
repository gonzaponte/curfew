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


@dataclass(frozen=True, eq=False, init=False)
class Dataset:
    """Independent, read-only float64 arrays in original observation order.

    Duplicate and negative X values are valid here. Model-specific domain and
    sample-size requirements belong to the fitting engine.
    """

    x: NDArray[np.float64]
    y: NDArray[np.float64]

    def __init__(self, x: ArrayLike, y: ArrayLike):
        x_array = _array(x, "X")
        y_array = _array(y, "Y")
        if x_array.size != y_array.size:
            raise DataValidationError("X and Y must have equal lengths.")
        object.__setattr__(self, "x", x_array)
        object.__setattr__(self, "y", y_array)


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
    if x_index == y_index:
        raise DataValidationError("X and Y must select distinct columns.")
    observations = rows if has_header else chain([first], rows)
    x, y = [], []
    for line, row in observations:
        if len(row) != width:
            raise DataValidationError(f"Line {line}: expected {width} columns, found {len(row)}.")
        x.append(_number(row[x_index], line, x_index, "X"))
        y.append(_number(row[y_index], line, y_index, "Y"))
    if not x:
        raise DataValidationError("Input contains no observations after the header.")
    return Dataset(x, y)


def parse_table(text: str, *, has_header: bool = False) -> Dataset:
    """Parse two columns of tab- or whitespace-separated observations.

    Blank lines are ignored. Tabs preserve empty cells; without tabs, runs of
    whitespace separate columns. Quoting is supported by parse_csv, not here.
    """

    def rows():
        for line, content in enumerate(_text(text).splitlines(), start=1):
            if not content.strip():
                continue
            row = content.split("\t") if "\t" in content else content.split()
            if len(row) != 2:
                raise DataValidationError(f"Line {line}: expected 2 columns, found {len(row)}.")
            yield line, row

    return _parse(rows(), has_header, 0, 1)


def parse_csv(
    text: str,
    *,
    has_header: bool = False,
    x_column: int | str = 0,
    y_column: int | str = 1,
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

    return _parse(rows(), has_header, x_column, y_column)
