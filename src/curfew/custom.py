"""Custom mathematical expressions interpreted from a small Python AST subset."""

import ast
import re
from dataclasses import dataclass

import numpy as np

from .models import Model

FUNCTIONS = {
    "exp": np.exp,
    "log": np.log,
    "log10": np.log10,
    "sqrt": np.sqrt,
    "sin": np.sin,
    "cos": np.cos,
    "tan": np.tan,
    "abs": np.abs,
    "sinh": np.sinh,
    "cosh": np.cosh,
    "tanh": np.tanh,
}
CONSTANTS = {"pi": np.pi, "e": np.e}
OPERATORS = {
    ast.Add: np.add,
    ast.Sub: np.subtract,
    ast.Mult: np.multiply,
    ast.Div: np.divide,
    ast.Pow: np.power,
}


def _evaluate(node, values):
    if isinstance(node, ast.Constant):
        return float(node.value)
    if isinstance(node, ast.Name):
        return values[node.id]
    if isinstance(node, ast.BinOp):
        return OPERATORS[type(node.op)](_evaluate(node.left, values), _evaluate(node.right, values))
    if isinstance(node, ast.UnaryOp):
        value = _evaluate(node.operand, values)
        return -value if isinstance(node.op, ast.USub) else value
    return FUNCTIONS[node.func.id](_evaluate(node.args[0], values))


@dataclass(frozen=True)
class CustomModel(Model):
    tree: ast.Expression
    display_name: str = "custom"

    def evaluate(self, x, parameters):
        x = np.asarray(x, dtype=float)
        p = np.asarray(parameters, dtype=float)
        if p.shape != (len(self.parameters),) or not np.all(np.isfinite(p)):
            raise ValueError("Provide one finite initial value for each custom parameter.")
        if not np.all(np.isfinite(x)):
            raise ValueError("X must be finite.")
        values = CONSTANTS | dict(zip(self.parameters, p)) | {"x": x}
        try:
            with np.errstate(over="raise", invalid="raise", divide="raise"):
                result = np.broadcast_to(_evaluate(self.tree.body, values), x.shape)
        except (ValueError, FloatingPointError, OverflowError) as error:
            raise ValueError(
                f"Custom expression is undefined for these X/parameter values: {error}"
            ) from error
        if not np.all(np.isfinite(result)):
            raise ValueError("Custom expression produced non-finite values.")
        return result


def create_custom_model(expression: str, parameters, *, name=None) -> CustomModel:
    """Create y=f(x, parameters) using arithmetic and named, single-argument functions.

    No attribute access, indexing, assignments or general Python execution is
    supported. Parameters must be explicitly named, unique, and used in the
    expression. Use ** for powers and log() for natural logarithms.
    """
    if name is not None and (not isinstance(name, str) or len(name) > 80):
        raise ValueError("Custom function names must be text of at most 80 characters.")
    display_name = (name or "").strip() or "custom"
    if not isinstance(expression, str) or not expression.strip() or len(expression) > 1000:
        raise ValueError("Enter a custom expression of 1–1000 characters.")
    if not isinstance(parameters, (list, tuple)) or not 1 <= len(parameters) <= 12:
        raise ValueError("Provide 1–12 custom parameter names.")
    reserved = set(FUNCTIONS) | set(CONSTANTS) | {"x"}
    for name in parameters:
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,31}", name):
            raise ValueError(
                "Parameter names must start with a letter and contain only letters, digits or underscores (maximum 32 characters)."
            )
        if name in reserved:
            raise ValueError(f"Parameter name {name!r} is reserved.")
    if len(set(parameters)) != len(parameters):
        raise ValueError("Custom parameter names must be unique.")
    try:
        tree = ast.parse(expression.strip(), mode="eval")
    except (SyntaxError, RecursionError) as error:
        raise ValueError(
            "Invalid expression syntax. Use ** for powers, e.g. a*x**2 + b."
        ) from error
    if len(list(ast.walk(tree))) > 200:
        raise ValueError("Custom expression is too complex (maximum 200 syntax nodes).")
    allowed_names = set(parameters) | set(CONSTANTS) | {"x"}
    used = set()

    def validate(node):
        if isinstance(node, ast.Constant):
            if isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
                raise ValueError("Expression constants must be finite real numbers.")
            try:
                finite = np.isfinite(float(node.value))
            except OverflowError:
                finite = False
            if not finite:
                raise ValueError("Expression constants must be finite real numbers.")
        elif isinstance(node, ast.Name):
            if node.id not in allowed_names:
                raise ValueError(f"Unknown name {node.id!r} in custom expression.")
            used.add(node.id)
        elif isinstance(node, ast.BinOp) and type(node.op) in OPERATORS:
            validate(node.left)
            validate(node.right)
        elif isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            validate(node.operand)
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id in FUNCTIONS
            and len(node.args) == 1
            and not node.keywords
        ):
            validate(node.args[0])
        else:
            raise ValueError(
                "Use arithmetic (+ - * / **), parentheses and supported math functions only."
            )

    validate(tree.body)
    unused = set(parameters) - used
    if unused:
        raise ValueError("Unused custom parameters: " + ", ".join(sorted(unused)))
    return CustomModel("custom", tuple(parameters), "y = " + expression.strip(), tree, display_name)
