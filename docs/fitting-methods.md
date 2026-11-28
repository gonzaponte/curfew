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
no winner is automatically chosen. Fits use unit weights unless measurement uncertainties are supplied.

## Custom functions

Select **Custom** and enter the right-hand side of `y = f(x)`, for example
`a * exp(-k*x) + c`. Declare parameters in order (`a, k, c`) and supply one
finite initial value per parameter (`2, 0.5, 1`). Custom models participate in
comparison, plotting and CSV/JSON exports with the same uncertainty-aware SciPy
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


## Measurement uncertainties and chi-square

Uncertainties are independent, symmetric 1σ standard deviations; correlations
and covariance matrices are not supported. Each enabled uncertainty column must
contain one finite, strictly positive value per observation. X-only uncertainty
is not supported. No rows are silently removed.

- None: minimize Σ(yᵢ−f(xᵢ))². Report χ² using unit σy; this is SSR, not a
  statistically calibrated goodness-of-fit statistic without known noise scales.
- Y only: minimize χ² = Σ[(yᵢ−f(xᵢ))/σyᵢ]². Linear-in-parameter models use a
  weighted design matrix; nonlinear models use SciPy curve_fit with supplied
  absolute σy values.
- Both axes: optimize model parameters and latent X coordinates ξᵢ jointly,
  minimizing χ² = Σ[((ξᵢ−xᵢ)/σxᵢ)² + ((f(ξᵢ)−yᵢ)/σyᵢ)²]. SciPy least_squares
  solves this errors-in-variables objective using a sparse Jacobian structure,
  initialized from the Y-weighted fit. This uses both axes rather than treating
  X error bars as decoration or using a vertical-residual approximation.

Results show χ², ν = n−p degrees of freedom, and reduced χ² = χ²/ν (all fits
require n>p). In the joint fit there are 2n residual terms and n+p optimized
variables. χ² is the converged local minimum, not a guarantee of a global
optimum. Reduced χ² near one is only meaningful when the model and independent
Gaussian measurement-error assumptions are justified. Changing the supplied
uncertainty scales changes χ². Do not compare χ² from different data/noise models
as if their scales were identical.

SSR, RMSE, MAE and R² remain vertical diagnostics at the original observed X.
For both-axis fits these differ from the minimized joint objective. Fitted-value
CSV exports retain σ columns and include adjusted_x and adjusted_fitted for
joint fits; JSON exports include the weighting method, χ², reduced χ² and ν.
Logarithmic/power joint fits constrain latent X positive. Gaussian width remains
positive. Custom-expression domain errors during optimization fail that candidate.

Python: `Dataset(x, y, sigma_y=sy)` or `Dataset(x, y, sigma_x=sx, sigma_y=sy)`.
CSV parsing accepts `sigma_x_column` and `sigma_y_column` selectors. The Dataset
makes defensive read-only copies of uncertainty arrays just as it does for X/Y.

References: [SciPy curve_fit](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.curve_fit.html)
and [least_squares](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.least_squares.html).


## Model suggestions

**Suggest models** screens the built-in linear, quadratic polynomial,
exponential, logarithmic, power-law and Gaussian models. It does not invent
custom expressions or search high-degree polynomials. At least 9 observations
and 6 distinct X values are required; constant Y produces guidance to try a
constant custom function instead of a curve-family ranking.

Three deterministic folds hold out every third sorted distinct-X group.
Duplicate X values remain together. Each model is trained on two folds and
scored on the held-out fold, then checked for successful fitting on all data.
Scores average squared held-out residuals over observations. With Y errors,
residuals are normalized by σy; with X/Y errors, fixed fitted model parameters
are scored using the minimized joint normalized X/Y distance, profiling each
held-out latent X. Held-out Y is never used to estimate model parameters.

Models must complete every fold and full-data fitting; skipped domains and
convergence failures are shown. Each fit has a 2000-evaluation limit; held-out
X/Y profiling has a 300-evaluation limit. Up to three candidates are offered,
choosing fewer parameters when scores are within 1%, with an additional
floating-point floor scaled to Y/noise units. Covariance/conditioning warnings
remain visible. No R² criterion is used and checkboxes do not change until
**Fit suggested models** is selected. Applying suggestions replaces the manual
selection and sets polynomial degree to two when applicable. Input changes
invalidate suggestions. Cancellation restarts the worker as for ordinary fits.

These are screening scores for the observed X range, not probabilities,
independent-test estimates, global-optimum certificates or evidence of the
physical mechanism. The folds do not model time dependence, grouped experiments
or correlated observations. Candidate selection itself uses the validation
scores, so subsequent generalization claims require independent validation.
Different noise assumptions can change rankings. Custom functions remain manual.

Reference: [cross-validation and model selection](https://scikit-learn.org/stable/modules/cross_validation.html).
The implementation uses the existing NumPy/SciPy engine, without scikit-learn.
