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
finite initial value per parameter (`2, 0.5, 1`). **Function name (optional)**
labels the curve, comparison, diagnostics and exports; blank names use `custom`.
Names are plain text, up to 80 characters. Additional candidates also have
optional names, independent expressions and settings. IDs distinguish candidates
even if their display names match. Custom models participate in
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
alongside other models' results. Advanced fit settings support named parameter
bounds, fixed values and multiple starts.

From Python:

```python
from curfew.custom import create_custom_model
from curfew.fitting import fit

model = create_custom_model("a * exp(-k*x) + c", ["a", "k", "c"], name="Decay")
result = fit(dataset, model, initial=[2, 0.5, 1])
```

The Python display name is `model.display_name`; `model.name` remains the
internal family key `custom`. Omit `name` or pass an empty string for the default.


## Measurement uncertainties and chi-square

Uncertainty columns contain symmetric 1σ standard deviations, independent by
default. The advanced covariance controls accept correlated errors within each
axis; see below. Each enabled uncertainty column must
contain one finite, strictly positive value per observation. X-only uncertainty
is not supported. No rows are silently removed.

- None: minimize Σ(yᵢ−f(xᵢ))². Report χ² using unit σy; this is SSR, not a
  statistically calibrated goodness-of-fit statistic without known noise scales.
- Y only: minimize χ² = Σ[(yᵢ−f(xᵢ))/σyᵢ]². Linear-in-parameter models use a
  weighted design matrix; nonlinear models use SciPy curve_fit with supplied
  absolute σy values.
- Both axes: optimize model parameters and latent X coordinates ξᵢ jointly,
  minimizing χ² = Σ[((ξᵢ−xᵢ)/σxᵢ)² + ((f(ξᵢ)−yᵢ)/σyᵢ)²]. SciPy least_squares
  solves this errors-in-variables objective using a sparse Jacobian structure for independent errors,
  initialized from the Y-weighted fit. This uses both axes rather than treating
  X error bars as decoration or using a vertical-residual approximation.

Results show χ², ν = n−p degrees of freedom, and reduced χ² = χ²/ν (all fits
require n>p). In the joint fit there are 2n residual terms and n+p optimized
variables. χ² is the converged local minimum, not a guarantee of a global
optimum. Reduced χ² near one is only meaningful when the model and supplied
Gaussian measurement-error covariance assumptions are justified. Changing the supplied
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


## Residual diagnostics and local inference

The Diagnostics tab separates residual inspection from the fit comparison.
All successful models selected with the shared Candidate models checkboxes
appear together, using the same colors as the Fit tab. Parameter details selects
only the model for the uncertainty table, profiles and bootstrap; it does not
filter the residual overlay. X corrections use open markers and hatched
histograms, Y corrections filled markers, with both components in their model's
color. Additional instances retain their labels and use diamond markers.

A horizontal count histogram beside the residual scatter shares its residual
axis, so vertical zoom/pan stays aligned. It uses the currently displayed
residuals, including normalized or whitened components. X/Y corrections have
separate, color-matched overlaid histograms with common bins; their legend
entries toggle each scatter/histogram pair together. Binning is automatic and
the projection is descriptive, not a normality test.
Vertical residuals are Y−f(X), evaluated at observed X. Normalized vertical
residuals divide by σy. For X/Y fits the normalized corrections are
(ξ−X)/σx and (f(ξ)−Y)/σy; their combined squared norm reproduces χ².
They are not interchangeable with vertical residuals.

Parameter standard errors and correlations use analytic Jacobians for built-in
models and adaptive finite differences for custom expressions. Unstable custom
derivatives suppress inference with a rescaling/domain warning. Without supplied uncertainties covariance is scaled
by χ²/ν. With supplied uncertainties their scale is treated as absolute. For
X/Y errors, nuisance X coordinates are eliminated locally using the Schur
complement, giving effective local variance σy²+(df/dx)²σx² in the information
matrix. This approximation is only for inference: fitting still minimizes the
full joint objective. Fixed parameters have zero conditional uncertainty and
are identified as fixed. Jacobian columns are balanced to unit norm before SVD; covariance is then
transformed back to the original parameter units. Thus changing seconds to
nanoseconds does not alone change identification. This does not repair a lack
of information or remove the need to center badly offset X. A balanced
Jacobian condition number over 1e8 or an active
parameter bound suppresses symmetric covariance estimates rather than showing
misleading errors. Non-identifiability does not invalidate the residual plot.

Optional 95% bands on the Fit tab are pointwise, local linearized intervals for
the mean response. Known-noise fits use normal critical values; estimated-noise
fits use Student-t critical values. Prediction bands additionally include the
estimated residual variance and are available only without supplied measurement
uncertainties. New-observation noise cannot be inferred from arbitrary supplied
σ columns. Bands are not simultaneous intervals or extrapolation guarantees.
Strong nonlinearity, non-Gaussian errors and parameters near constraints require
more detailed inference than these local approximations.

## Bounds, fixed parameters and multiple starts

Collapsed Advanced fit settings configure one model at a time. Blank initial
values use automatic estimates; bounds may be one-sided. Fixed parameters need
an explicit value, are removed from optimization, and reduce the free parameter
count used in ν=n−p. Equal lower/upper bounds are rejected; use Fixed instead.
Gaussian width remains positive. Named options work for custom and built-in
models and all uncertainty modes. Settings are per candidate instance and apply to the current dataset. Additional
candidates allow several polynomial degrees or distinct custom expressions at
once, each with its own starts, loss, bounds, fixed values and optional label.
Up to 20 additional instances can accompany the twelve family selections.

Choose one to eight deterministic starting points. Each is independently fitted;
the converged result with lowest selected objective is retained, failed starts remain recorded,
and substantially different objectives or similar objectives with different
parameter solutions produce a warning. Start outcomes include fitted parameter
vectors. Bound activity checks scale with parameter magnitudes. Start outcomes
are available under Diagnostics. Multiple starts do not certify a global minimum.

Python example:

```python
result = fit(
    dataset,
    "exponential",
    initial={"amplitude": 2, "rate": -0.5},
    bounds={"amplitude": [0, None], "rate": [None, 0]},
    fixed={},
    starts=4,
)
```

## Model suggestions

Suggestions screen the eleven built-in families, using degree two for polynomial.
Custom expressions and high-degree polynomial searches remain manual. At least
nine observations and six distinct X values are required. Constant Y returns
guidance to use a constant custom function rather than a family ranking.

Validation choices are interleaved X groups, contiguous X blocks, forward in
X/time, or explicit experimental groups. Duplicate X values stay together for
X-based strategies. Explicit group labels stay together even when X differs.
Forward validation uses expanding training windows strictly before each test
block. There are three folds; for forward validation only later blocks are
scored. Scores are averaged over all held-out observations, not over unequal
folds. Fold standard deviation is descriptive, not a confidence interval.

A constant baseline is estimated separately from each training fold, using
generalized least squares when covariance is supplied, or inverse-variance Y weights otherwise. Candidate scores are squared residuals
(no uncertainty), normalized squared Y residuals (Y only), or normalized joint
X/Y distances with model parameters fixed (both axes). Held-out Y never estimates
model parameters. Candidates must converge in every fold and on all data, have
locally identifiable full-data parameters, improve over the constant baseline
by at least 10%, and score no worse than the best score plus 25% of the gap from
the best to baseline (apart from a scale-aware floating-point tolerance).

Up to five eligible candidates are shown. Simpler candidates are preferred when
scores differ by at most 1%, with a numerical floor scaled to Y/noise units.
Skipped domains, poor identification, weak scores and convergence failures are
explained. User selection changes only on Fit suggested models. Applying a
suggested polynomial sets degree two. Suggestions use default model settings;
manual bounds/fixed/loss settings are applied when fitting the chosen models.
Additional manual instances are disabled when applying the suggested selection.
Each screening fit has a 2000-evaluation limit and held-out X profiling 300.

Scores are screening aids within the observed X range, not probabilities or
independent-test performance estimates. Selection itself uses these scores.
Correlated experiments or time dependence require appropriate group/forward
validation; independent validation is still needed for generalization claims.

Reference: [cross-validation and model selection](https://scikit-learn.org/stable/modules/cross_validation.html).
No scikit-learn dependency is introduced; NumPy and SciPy provide the engine.


## Correlated measurement errors

In Data → Covariance matrices, enable correlated errors and supply an `n × n`
JSON Y covariance matrix in observation order, optionally an X matrix. Units
are squared axis units. Matrices must be finite, symmetric positive definite;
dense input is limited to 500 observations. If standard-deviation columns are
also supplied they must match the square roots of the covariance diagonals.
Choose uncertainty columns **None** to derive all marginal errors from the
matrices; **Y only** can supply diagonal Y errors plus an X covariance. X errors
still require Y errors. Cross-axis X/Y covariance is not supported.

With `C = L Lᵀ`, residuals are whitened using `L⁻¹`. The Y-only objective is
`rᵀ Cᵧ⁻¹ r`. Joint fitting minimizes
`(ξ−X)ᵀ Cₓ⁻¹ (ξ−X) + (f(ξ)−Y)ᵀ Cᵧ⁻¹ (f(ξ)−Y)`.
Correlated joint fits use dense numerical Jacobians. Local covariance eliminates
latent X with `Ceff = Cᵧ + D Cₓ D`, where `D = diag(df/dx)` at the fitted ξ.
Fitting still uses the full joint objective. Plot error bars show marginal
standard deviations; they do not depict correlations. Whitened diagnostics mix
observations in input order; their joint squared norm equals generalized χ² for
ordinary least squares. JSON/session exports retain the full matrices.

Screening rejects nonzero covariance across training/test folds, preventing
information leakage. Independent experimental blocks may be used with grouped
validation. Covariance submatrices and generalized scoring are preserved.

```python
data = Dataset(x, y, cov_y=cy, cov_x=cx)  # cx is optional
```

## Profile intervals and parametric bootstrap

Diagnostics → Profile and bootstrap keeps repeated inference off the default
view. Select a candidate and a free parameter; supply a range or use the local
error to choose it. Profiling fixes that parameter and refits all other free
parameters and latent X coordinates, preserving bounds/fixed values/starts.
Known Gaussian noise uses the 95% χ²₁ threshold on Δχ²; estimated common Y noise
uses ΔSSR/(SSRmin/ν) against F₁,ν. Grid crossings are refined numerically. Open
endpoints mean the interval did not close within the evaluated range. Better
minima found during profiling withhold the interval and request a refit.
Thresholds are regular-model approximations and can be unreliable at boundaries
or with weak identification. Robust loss profiles are disabled.

Parametric bootstrap generates 20–2000 seeded Gaussian experiments around the
fitted curve and refits the same estimator. It uses supplied Y covariance/σy,
or an estimated common noise scale when none was supplied. X/Y simulations
perturb fitted latent X and its predicted response independently across axes,
with the supplied within-axis covariance. Unknown-noise robust fits estimate
the inlier scale by the residual median absolute deviation. Bootstrap preserves
constraints, polynomial degree, fixed values and the robust loss. It does not
simulate model-selection uncertainty or an outlier-contamination mechanism.

Results include all parameter samples, failed-refit counts and 95% percentile
intervals; intervals require at least 20 and 80% successful refits. Fixed
parameters have degenerate conditional intervals. Very small repeat counts are
useful for checking a setup, not precise tail estimation. Zero estimated noise
requires supplied measurement uncertainties. Progress and Cancel remain
available, and analyses can be exported or saved with the session.

References: [profile confidence intervals](https://lmfit.github.io/lmfit-py/confidence.html),
[SciPy χ² distribution](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.chi2.html).

## Robust losses

Advanced fit settings offer Huber and soft-L1 losses through SciPy least_squares.
The scale is positive and expressed in residual units: Y units with no supplied
errors, or dimensionless whitened units with errors. The reported minimized
objective is `scale² Σ ρ((r/scale)²)`; ordinary least squares uses `ρ(z)=z`.
χ² remains the raw sum of squared whitened residuals at the robust optimum,
not the minimized robust objective or a calibrated robust goodness-of-fit test.
The comparison adds a separate Loss minimum column only when needed.

Symmetric least-squares covariance, its curve bands and χ²/F profiles are
withheld for robust estimators. Use the explicitly noise-model-dependent
parametric bootstrap instead. Robust losses act on Cholesky-whitened components
with correlated errors and therefore depend on the whitening basis/observation
order; this is not a rotation-invariant multivariate robust estimator.

Reference: [SciPy robust least squares](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.least_squares.html).


## Physical-process models

The candidate list and additional-instance templates include five extra families.
These are phenomenological models: a good fit alone does not establish the
underlying physical mechanism. Amplitudes are changes/peak heights, not areas.

| Candidate | Formula | Applications and parameter meaning |
| --- | --- | --- |
| Sigmoid | `b + A*expit((x-c)/w)` | Smooth transitions and thermal occupancy (with a signed amplitude); `c` is the midpoint, `w > 0` is the transition scale. Both plateau directions are supported. |
| Lorentzian | `b + A/(1+((x-c)/gamma)**2)` | Isolated spectral lines and resonance peaks near resonance; `gamma > 0` is the half width at half maximum, so FWHM is `2*gamma`. Signed amplitude allows dips. |
| Exponential decay | `b + A*exp(-x/tau)` | First-order relaxation, radioactive decay with background, and discharge signals; `tau > 0` is the time constant. Negative amplitude describes recovery toward the baseline. |
| Saturation | `b + A*x/(K+x)` | Langmuir adsorption or Michaelis–Menten responses; `K > 0` is the half-saturation X and `x >= 0`. |
| Damped oscillation | `b + A*exp(-g*x)*cos(2*pi*f*x+phase)` | Underdamped ring-down signals; `g >= 0`, `f > 0` in cycles per X unit, phase in radians, `A >= 0`. |

Python IDs are `sigmoid`, `lorentzian`, `decay`, `saturation`, and
`damped_oscillation`. Full parameter names appear in the controls and exports.
Decay and oscillation use the entered X origin; for time measurements use elapsed
time from an appropriate reference. Shift the data origin explicitly when needed.
They are mathematically defined for negative X, but large backward extrapolation
can overflow. Saturation constrains latent X nonnegative in both-axis fits.

Starting estimates use edge levels and half-height widths for peaks, endpoint
plateaus for transitions, and interpolated FFT plus sinusoidal regression for
ring-down signals. Irregular/duplicate X is supported, but irregular sampling,
aliasing, insufficient time coverage, overlapping peaks, missing plateaus or
poorly resolved widths can produce local minima or weak identification. Supply
starting values or multiple starts when needed. Covariance uses analytic
parameter/X derivatives; all five families support robust losses, uncertainties,
profiles, bootstrap and session/export workflows. Model suggestions still show
at most five candidates and use the existing held-out screening criteria.

References: [SciPy logistic sigmoid](https://docs.scipy.org/doc/scipy/reference/generated/scipy.special.expit.html),
[SciPy Gaussian/Cauchy line profiles](https://docs.scipy.org/doc/scipy/reference/generated/scipy.special.voigt_profile.html),
[OpenStax damped oscillations](https://openstax.org/books/university-physics-volume-1/pages/15-5-damped-oscillations),
[IUPAC adsorption terminology](https://goldbook.iupac.org/terms/view/AT00165).
