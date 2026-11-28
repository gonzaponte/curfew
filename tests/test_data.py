"""Data import must preserve observations and reject invalid inputs explicitly."""

from dataclasses import FrozenInstanceError

import numpy as np
import pytest
from numpy.testing import assert_array_equal

from curfew.data import Dataset, DataValidationError, parse_csv, parse_table


def test_dataset_owns_read_only_float64_arrays():
    original = np.array([3, -1, 3], dtype=np.int32)
    data = Dataset(original, [6, 2, 7])
    original[0] = 99
    assert_array_equal(data.x, [3, -1, 3])
    assert_array_equal(data.y, [6, 2, 7])
    assert data.x.dtype == data.y.dtype == np.dtype("float64")
    for values in (data.x, data.y):
        with pytest.raises(ValueError):
            values[0] = 0
    with pytest.raises(FrozenInstanceError):
        data.x = np.array([1])


def test_dataset_copies_even_existing_float64_arrays():
    original = np.array([1.0])
    data = Dataset(original, original)
    assert not np.shares_memory(data.x, original)
    assert not np.shares_memory(data.y, original)
    assert not np.shares_memory(data.x, data.y)


@pytest.mark.parametrize(
    "x,y,message",
    [
        ([], [], "at least one"),
        ([1], [], "at least one"),
        ([1, 2], [3], "equal lengths"),
        (1, [2], "one-dimensional"),
        ([[1]], [2], "one-dimensional"),
        ([1], [[2]], "one-dimensional"),
        ([[1], [2, 3]], [2], "real numbers"),
        ([1j], [2], "real numbers"),
        ([True], [2], "real numbers"),
        (["bad"], [2], "real numbers"),
        ([1], [None], "finite"),
        ([np.nan], [2], "X observation 1.*finite"),
        ([1], [np.inf], "Y observation 1.*finite"),
        ([1, -np.inf], [2, 3], "X observation 2.*finite"),
    ],
)
def test_dataset_rejects_invalid_arrays(x, y, message):
    with pytest.raises(DataValidationError, match=message):
        Dataset(x, y)


@pytest.mark.parametrize("parser", [parse_table, parse_csv])
@pytest.mark.parametrize("text", ["", " \n\t\n", "\ufeff", "\r\n"])
def test_empty_input(parser, text):
    with pytest.raises(DataValidationError, match="no observations"):
        parser(text)


@pytest.mark.parametrize("parser", [parse_table, parse_csv])
def test_input_must_be_decoded_text(parser):
    with pytest.raises(DataValidationError, match="must be text"):
        parser(b"1,2")


@pytest.mark.parametrize("newline", ["\n", "\r\n", "\r"])
@pytest.mark.parametrize("separator", [" ", "   ", "\t"])
def test_pasted_table_headers_bom_blank_lines_and_scientific_notation(newline, separator):
    text = newline.join(
        ["\ufeff", f"X{separator}Y", "", f" -2e1{separator} 3.5 ", f"0{separator}-4"]
    )
    data = parse_table(text, has_header=True)
    assert_array_equal(data.x, [-20, 0])
    assert_array_equal(data.y, [3.5, -4])


@pytest.mark.parametrize(
    "text,message",
    [
        ("1", "Line 1: expected 2 columns"),
        ("1 2 3", "Line 1: expected 2 columns"),
        ("1\t\t2", "Line 1: expected 2 columns"),
        ("1\t", r"Line 1, column 2 \(Y\): missing"),
        ("\t2", r"Line 1, column 1 \(X\): missing"),
        ("1 two", r"Line 1, column 2 \(Y\): expected a real"),
        ("1 2\n3 NaN", r"Line 2, column 2 \(Y\): value must be finite"),
        ("X Y\n1 2", "Line 1, column 1"),
    ],
)
def test_invalid_pasted_tables(text, message):
    with pytest.raises(DataValidationError, match=message):
        parse_table(text)


@pytest.mark.parametrize("newline", ["\n", "\r\n", "\r"])
def test_csv_selects_trimmed_header_names_and_ignores_text_columns(newline):
    text = newline.join(["\ufeff Label , Time , Value ", '"sample, A", -2e1 , 3.5', "B,0,-4"])
    data = parse_csv(text, has_header=True, x_column=" Time ", y_column="Value")
    assert_array_equal(data.x, [-20, 0])
    assert_array_equal(data.y, [3.5, -4])


def test_csv_selects_indices_without_header_and_preserves_order():
    data = parse_csv('note,3,6\n"another\nnote",-1,2\nlast,3,7', x_column=1, y_column=2)
    assert_array_equal(data.x, [3, -1, 3])
    assert_array_equal(data.y, [6, 2, 7])


def test_csv_defaults_select_first_two_columns():
    data = parse_csv('"1","2",ignored\n3,4,text')
    assert_array_equal(data.x, [1, 3])
    assert_array_equal(data.y, [2, 4])


def test_csv_control_characters_in_labels_do_not_shift_physical_lines():
    data = parse_csv("note\vlabel,1,2\n\nnext,3,4", x_column=1, y_column=2)
    assert_array_equal(data.x, [1, 3])
    assert_array_equal(data.y, [2, 4])


@pytest.mark.parametrize(
    "text,kwargs,message",
    [
        ("1,2", {"x_column": "X"}, "has_header=True"),
        ("X,Y\n1,2", {"has_header": True, "x_column": "missing"}, "exactly one header"),
        ("X,X\n1,2", {"has_header": True, "x_column": "X"}, "exactly one header"),
        ("X,Y\n1,2", {"has_header": True, "x_column": "x"}, "exactly one header"),
        ("1,2", {"x_column": -1}, "Column index"),
        ("1,2", {"y_column": 2}, "Column index"),
        ("1,2", {"x_column": True}, "Column index"),
        ("1,2", {"x_column": 0.5}, "Column index"),
        ("1,2", {"x_column": None}, "Column index"),
        ("1,2", {"y_column": 0}, "distinct columns"),
        ("X,Y\n1,2", {"has_header": True, "y_column": "X"}, "distinct columns"),
    ],
)
def test_invalid_column_selection(text, kwargs, message):
    with pytest.raises(DataValidationError, match=message):
        parse_csv(text, **kwargs)


@pytest.mark.parametrize(
    "text,message",
    [
        ("1,2\n3", "Line 2: expected 2 columns, found 1"),
        ("1,2\n3,4,5", "Line 2: expected 2 columns, found 3"),
        ("1,", r"Line 1, column 2 \(Y\): missing"),
        (",2", r"Line 1, column 1 \(X\): missing"),
        ('"",2', "Line 1, column 1.*missing"),
        ('"   ",2', "Line 1, column 1.*missing"),
        ("1,word", "Line 1, column 2.*real number"),
        ("1,NaN", "Line 1, column 2.*finite"),
        ("inf,2", "Line 1, column 1.*finite"),
        ("1,-Infinity", "Line 1, column 2.*finite"),
        ("1,1e999", "Line 1, column 2.*finite"),
        ('1,"2', "Line 1: malformed CSV"),
        ('1,"2"oops', "Line 1: malformed CSV"),
        ("X,Y\n1,2", "Line 1, column 1.*real number"),
        ("1;2", "Column index"),
    ],
)
def test_invalid_csv(text, message):
    with pytest.raises(DataValidationError, match=message):
        parse_csv(text)


@pytest.mark.parametrize("parser,text", [(parse_table, "X Y"), (parse_csv, "X,Y")])
def test_header_only_is_not_a_dataset(parser, text):
    with pytest.raises(DataValidationError, match="no observations after the header"):
        parser(text, has_header=True)


def test_errors_refer_to_physical_lines_after_header_and_blank_lines():
    for parser, text in [(parse_table, "\nX Y\n1 2\n\n3 bad"), (parse_csv, "\nX,Y\n1,2\n\n3,bad")]:
        with pytest.raises(DataValidationError, match=r"Line 5, column 2 \(Y\)"):
            parser(text, has_header=True)


def test_csv_error_in_multiline_record_uses_start_line_and_selected_column():
    text = 'label,X,Y\n"first\nobservation",1,2\n\n"second\nobservation",bad,4'
    with pytest.raises(DataValidationError, match=r"Line 5, column 2 \(X\)"):
        parse_csv(text, has_header=True, x_column="X", y_column="Y")


def test_unselected_columns_still_require_consistent_row_width():
    with pytest.raises(DataValidationError, match="Line 3: expected 3 columns"):
        parse_csv("X,Y,label\n1,2,a\n3,4", has_header=True)
