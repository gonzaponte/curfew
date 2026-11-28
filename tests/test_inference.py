import numpy as np

from curfew.custom import create_custom_model
from curfew.data import Dataset
from curfew.fitting import fit
from curfew.inference import parameter_inference


def test_known_weighted_covariance_and_joint_profile_covariance():
    x = np.linspace(0, 4, 20)
    y = 2 * x + 1
    design = np.c_[x, np.ones(len(x))]
    for sx in (None, np.full(len(x), 0.1)):
        data = Dataset(x, y, sigma_y=np.full(len(x), 0.2), sigma_x=sx)
        result = fit(data, "linear")
        info = parameter_inference(data, result, x)
        variance = 0.2**2 + (0 if sx is None else (2 * 0.1) ** 2)
        expected = np.linalg.inv(design.T @ design) * variance
        np.testing.assert_allclose(info["covariance"], expected, rtol=1e-5)
        assert info["identifiable"]
        assert info["bands"]["prediction_lower"] is None


def test_estimated_noise_and_nonidentifiable_model():
    x = np.linspace(0, 4, 30)
    data = Dataset(x, 2 * x + 1 + np.random.default_rng(2).normal(0, 0.1, len(x)))
    result = fit(data, "linear")
    info = parameter_inference(data, result, x)
    assert info["bands"]["prediction_upper"][0] > info["bands"]["confidence_upper"][0]
    model = create_custom_model("(a+b)*x", ["a", "b"])
    result = fit(data, model, initial=[1, 1])
    info = parameter_inference(data, result, x)
    assert not info["identifiable"] and info["covariance"] is None


def test_analytic_derivatives_resolve_large_x_small_rate():
    from curfew.inference import model_derivatives
    from curfew.models import get_model

    x = np.linspace(0, 1e9, 20)
    p = np.array([2.0, 1e-9])
    jacobian, slope = model_derivatives(get_model("exponential"), x, p)
    np.testing.assert_allclose(jacobian[:, 1], 2 * x * np.exp(1e-9 * x), rtol=1e-12)
    np.testing.assert_allclose(slope, 2e-9 * np.exp(1e-9 * x), rtol=1e-12)
    data = Dataset(x, 2 * np.exp(1e-9 * x), sigma_y=np.full(len(x), 0.1))
    assert parameter_inference(data, fit(data, "exponential"))["identifiable"]


def test_units_do_not_change_identifiability_or_physical_errors():
    x = np.linspace(0, 4, 30)
    y = 2 * x + 1
    infos = []
    for scale in [1, 1e9, 1e-9]:
        data = Dataset(x * scale, y, sigma_y=np.full(len(x), 0.1))
        result = fit(data, "linear")
        info = parameter_inference(data, result)
        assert info["identifiable"]
        infos.append(
            (
                result.parameters[0] * scale,
                info["standard_errors"]["slope"] * scale,
                info["standard_errors"]["intercept"],
                info["condition_number"],
            )
        )
    np.testing.assert_allclose(infos, np.tile(infos[0], (3, 1)), rtol=1e-6)
