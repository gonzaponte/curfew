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
