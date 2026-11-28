# Fitting methods

Models use natural logarithms. Linear: slope*x + intercept. Polynomial:
Σ cᵢxⁱ, degree 1–6, coefficients ascending. Exponential: amplitude*exp(rate*x).
Logarithmic: scale*ln(x) + offset. Power: amplitude*x^exponent.
Gaussian: baseline + amplitude*exp(-0.5*((x-center)/sigma)^2).
Power and logarithmic models require X > 0; Gaussian sigma must be positive.

Linear, polynomial and logarithmic fits use NumPy least squares without transforming Y.
Other families use SciPy curve_fit with an evaluation limit and initial estimates
from log-linear regression or peak location/spread. Gaussian sigma is bounded positive.
An explicit initial vector can be passed to fit(). Fits require more observations
than parameters. Rank deficiency is rejected; conditioning and covariance warnings
are exposed. Nonlinear convergence is local and is not proof of scientific validity.

SSR = sum((observed-predicted)^2); RMSE = sqrt(SSR/n); MAE = mean(abs(residual)).
R² = 1 - SSR/sum((observed-mean(observed))^2). R² is undefined (null) for
constant observations and may be negative. It is not a probability or a reliable
sole criterion for nonlinear model selection. Adding polynomial terms can improve
in-sample metrics while worsening predictions. Comparisons preserve user order;
no winner is automatically chosen. Fits are unweighted, with no uncertainty model.

## Custom functions

Select **Custom** and enter the right-hand side of `y = f(x)`, for example
`a * exp(-k*x) + c`. Declare parameters in order (`a, k, c`) and supply one
finite initial value per parameter (`2, 0.5, 1`). Custom models participate in
comparison, plotting and CSV/JSON exports with the same unweighted SciPy
least-squares fitting and diagnostics as built-in models.

Expressions support `+`, `-`, `*`, `/`, `**`, unary signs and parentheses, plus
single-argument `exp`, `log` (natural log), `log10`, `sqrt`, `sin`, `cos`, `tan`,
`abs`, `sinh`, `cosh` and `tanh`. Angles are radians. Constants `pi` and `e`
are available. Use `x` as the independent variable and `**` rather than `^`
for powers. Scalar-valued expressions such as `a` are broadcast across X.

Parameter names must be unique, used in the expression, start with an ASCII
letter and contain only letters, digits or underscores (up to 32 characters).
They cannot reuse `x`, constants or function names. Limits are 12 parameters,
1000 expression characters and 200 syntax nodes. The expression is interpreted
from a restricted syntax tree: no general Python execution, imports, attribute
access, indexing, assignments, comprehensions or user-defined code blocks.

Custom fits require more observations than parameters and varying X. Initial
values matter: a poor starting point can fail to converge or reach a local
minimum. Expressions must produce finite real values on all observations and
the plotted grid. Domain errors and overflow stop that candidate and are shown
alongside other models' results. Custom parameter bounds are not yet supported.

From Python:

```python
from curfew.custom import create_custom_model
from curfew.fitting import fit

model = create_custom_model("a * exp(-k*x) + c", ["a", "k", "c"])
result = fit(dataset, model, initial=[2, 0.5, 1])
```
