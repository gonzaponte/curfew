from curfew.preview import preview_data


def test_preview_preserves_text_and_identifies_invalid_cells():
    result = preview_data(
        {
            "text": 'name,X,Y,sy\n"a,b",1,bad,.2\nc,2,3,0',
            "format": "csv",
            "header": True,
            "x_column": "X",
            "y_column": "Y",
            "uncertainties": "y",
            "sigma_y_column": "sy",
        }
    )
    assert result["rows"][0][0] == "a,b"
    assert {(e["row"], e["column"]) for e in result["errors"]} == {(0, 2), (1, 3)}
    assert result["roles"] == {"X": 1, "Y": 2, "sigma_y": 3}


def test_preview_exposes_missing_cells_instead_of_dropping_rows():
    result = preview_data({"text": "1 2\n3", "format": "table"})
    assert len(result["rows"]) == 2
    assert any(e["row"] == 1 and e["column"] == 1 for e in result["errors"])
