"""Ticker-local V1-S models. Each call owns exactly one symbol and five heads.

Training and validation must already have matured by their respective cutoffs.
Rows before len(validation) in adapt() are fit inputs, never scored forecasts.
"""
import numpy as np


def _matrix(value, width, *, binary=False):
    a = np.asarray(value, dtype=np.float64)
    if a.size == 0 and a.ndim == 1:
        a = a.reshape(0, width)
    if a.ndim != 2 or a.shape[1] != width or not np.isfinite(a).all():
        raise ValueError(f"Expected a finite matrix with {width} columns")
    if binary and not np.all((a == 0) | (a == 1)):
        raise ValueError("Labels must be binary")
    return a


def _sigmoid(z):
    return 1 / (1 + np.exp(-np.clip(z, -30, 30)))


def _logit(p):
    p = np.clip(p, 1e-5, 1 - 1e-5)
    return np.log(p / (1 - p))


def _local_logistic(x, y, query, prior):
    """S3. Fit five L2-penalized logistic regressions with a shared curvature bound."""
    mu, scale = x.mean(0), np.maximum(x.std(0), 1e-7)
    def design(a):
        z = np.clip((a - mu) / scale, -5, 5)
        return np.column_stack((np.ones(len(a)), z, z[:, 1] * z[:, 3], np.abs(z[:, 0])))
    a = design(x)
    penalty = np.full((a.shape[1], 1), 12.)
    penalty[0] = 1.
    center = np.zeros((len(penalty), 5))
    center[0] = _logit(prior)
    w = center.copy()
    # The Bernoulli curvature is bounded above by 1/4 for every training row.
    h = .25 * (a.T @ a) + np.diag(penalty[:, 0])
    for _ in range(10):
        grad = a.T @ (y - _sigmoid(a @ w)) - penalty * (w - center)
        w += np.linalg.solve(h, grad)
    return _sigmoid(design(query) @ w)


def _regimes(x, y, query, prior):
    """S5. Hierarchically smooth empirical barrier rates in nested market states."""
    def signals(a):
        vol = np.maximum(np.abs(a[:, 3]), 1e-6)
        trend = a[:, 2] / (np.sqrt(20) * vol)
        shock = (np.abs(a[:, 0]) + .5 * np.abs(a[:, 4])) / vol
        return vol, trend, shock
    vol, trend, shock = signals(x)
    v_edges = np.quantile(vol, [1/3, 2/3])
    t_edges = np.quantile(trend, [1/3, 2/3])
    shock_edge = np.quantile(shock, .90)
    def states(v, t, s):
        v = np.searchsorted(v_edges, v)
        vs = 2 * v + (s > shock_edge)
        return v, vs, 3 * vs + np.searchsorted(t_edges, t)
    def rates(index, parent, strength):
        n = np.bincount(index, minlength=len(parent))[:, None]
        sums = np.column_stack([np.bincount(index, col, minlength=len(parent)) for col in y.T])
        return (sums + strength * parent) / (n + strength)
    v, vs, cell = states(vol, trend, shock)
    broad = rates(v, np.broadcast_to(prior, (3, 5)), 32)
    shocked = rates(vs, np.repeat(broad, 2, axis=0), 24)
    fine = rates(cell, np.repeat(shocked, 3, axis=0), 20)
    return fine[states(*signals(query))[2]]


def local(x, y, query):
    """Fit only this ticker's history. An empty training set means abstention."""
    x, y, query = _matrix(x, 16), _matrix(y, 5, binary=True), _matrix(query, 16)
    if len(x) != len(y):
        raise ValueError("Mismatched local training data")
    if len(x) == 0:
        return {k: np.zeros((len(query), 5), np.float32) for k in ('S3-local', 'S5-regime')}
    prior = (y.sum(0) + .5) / (len(y) + 1)
    return {
        'S3-local': _local_logistic(x, y, query, prior).astype(np.float32),
        'S5-regime': _regimes(x, y, query, prior).astype(np.float32),
    }


def _choose(p, mean, y):
    """S6. Tune the model and its weight versus the equal blend on validation."""
    v = len(y)
    chosen = np.zeros(5, dtype=int)
    alpha = np.zeros(5)
    if v:
        baseline = mean[:v] - y
        delta = p[:, :v] - mean[:v]
        best = np.full(5, np.inf)
        for weight in (0., .25, .5, .75, 1.):
            # Penalize single-model concentration as validation becomes sparse.
            error = np.square(baseline + weight * delta).sum(axis=1) + .25 * weight**2
            ids = np.argmin(error, axis=0)
            loss = error[ids, np.arange(5)]
            better = loss < best
            chosen[better], alpha[better], best[better] = ids[better], weight, loss[better]
    values = p[chosen, :, np.arange(5)].T
    return mean + alpha * (values - mean), chosen, alpha


def _calibrate(p, y):
    """S7. Regularized Platt scaling, shrinking to the identity on sparse heads."""
    z = _logit(p)
    x = z[:len(y)]
    a, b = np.ones(5), np.zeros(5)
    if len(y):
        for _ in range(6):
            estimate = _sigmoid(a * x + b)
            w = estimate * (1 - estimate)
            residual = y - estimate
            aa = (w * x * x).sum(0) + 8.
            bb = w.sum(0) + 4.
            ab = (w * x).sum(0)
            ga = (residual * x).sum(0) - 8. * (a - 1.)
            gb = residual.sum(0) - 4. * b
            det = aa * bb - ab**2
            a = np.clip(a + (bb * ga - ab * gb) / det, .1, 3.)
            b = np.clip(b + (aa * gb - ab * ga) / det, -3., 3.)
    return _sigmoid(z * a + b), a, b


def _retrain(p, calibrated, y, feedback):
    """S8. Learn residual errors versus disagreement and confidence per head."""
    spread = p.std(0)
    features = np.stack((np.ones_like(calibrated), calibrated - .5, 4 * spread,
                         np.max(p, axis=0) - calibrated), axis=2)
    # Fit five independent ridge corrections. Equal observation weights keep
    # rare, high-surprise wins from shifting the probability scale upward.
    corrected = calibrated.copy()
    if len(y):
        x = features[:len(y)].transpose(1, 0, 2)
        error = (y - calibrated[:len(y)]).T
        wt = x.transpose(0, 2, 1)
        coef = np.linalg.solve(wt @ x + 16. * np.eye(4), wt @ error[:, :, None])
        correction = np.einsum('nhk,hk->nh', features, coef[:, :, 0])
        corrected += np.clip(correction, -.20, .20)
    # Frozen prospective errors are newer than validation. Learn a second
    # local residual correction ONLY for today's row, weighted by similarity.
    n, losses = np.zeros(5, int), np.zeros(5, int)
    numerator, mass = np.zeros(5), np.zeros(5)
    for row in feedback:
        head, prob, hit = row['head'], row['prob'], row['hit']
        if (not isinstance(head, (int, np.integer)) or isinstance(head, (bool, np.bool_))
                or not 0 <= head < 5 or not 0 <= prob <= 1 or not isinstance(hit, (bool, np.bool_))):
            raise ValueError("Invalid settled S8 result")
        if not len(corrected):
            raise ValueError("Missing current row")
        err = float(hit) - prob
        weight = 1 / (1 + ((corrected[-1, head] - prob) / .15)**2)
        numerator[head] += weight * err
        mass[head] += weight
        n[head] += 1
        losses[head] += int(not hit)
    if len(corrected):
        corrected[-1] += np.clip(numerator / (mass + 8.), -.20, .20)
    return np.clip(corrected, .00001, .99999), n, losses


def adapt(models, validation, feedback):
    """S6–S8 each produce an independently scored series for this ticker."""
    y = _matrix(validation, 5, binary=True)
    names = sorted(models)
    if not names:
        raise ValueError("Missing model predictions")
    p = np.stack([_matrix(models[name], 5) for name in names])
    if len(y) > p.shape[1] or np.any((p < 0) | (p > 1)):
        raise ValueError("Invalid probability matrix or validation length")
    if feedback and len(y) == p.shape[1]:
        raise ValueError("S8 feedback requires a distinct current query")
    mean = p.mean(0)
    auto, chosen, alpha = _choose(p, mean, y)
    calibrated, slope, intercept = _calibrate(auto, y)
    retrained, n, losses = _retrain(p, calibrated, y, feedback)
    outputs = {'S6-auto': auto, 'S7-calibrated': calibrated, 'S8-retrained': retrained}
    # Expose an untuned baseline for input rows. Do not present a fitted score
    # on the same labels used for model selection as an unseen observation.
    for key, value in outputs.items():
        value[:len(y)] = mean[:len(y)]
        outputs[key] = value.astype(np.float32)
    diagnostics = {
        'validationN': len(y),
        'choices': [names[i] if w else 'mean' for i, w in zip(chosen, alpha)],
        'weight': alpha.tolist(), 'slope': slope.round(6).tolist(),
        'intercept': intercept.round(6).tolist(),
        'feedbackN': n.tolist(), 'feedbackMisses': losses.tolist(),
    }
    return outputs, diagnostics
