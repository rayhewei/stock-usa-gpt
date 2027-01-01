"""V1-S1 and S2 CPU classifiers. The caller owns the training cutoff.

The heads are A up, A down, B up, B down and C either. Each is a separate
binary event. Crossing one barrier never rules out a second crossing.
"""
import numpy as np

NAMES = ("S1-xgb", "S1-lgbm", "S2-cat", "S2-forest")
CHUNK = 65536


def _chunks(query):
    for start in range(0, len(query), CHUNK):
        yield start, np.ascontiguousarray(query[start:start + CHUNK], dtype=np.float32)


def _boosters(x, target, seed, threads, leaf):
    import xgboost as xgb
    import lightgbm as lgb
    from catboost import CatBoostClassifier

    model = xgb.train(
        dict(objective="binary:logistic", tree_method="hist", max_bin=64,
             max_depth=4, eta=.12, min_child_weight=max(.25, leaf / 6),
             nthread=threads, seed=seed, verbosity=0),
        xgb.DMatrix(x, label=target, nthread=threads), num_boost_round=36)
    yield "S1-xgb", model.inplace_predict

    model = lgb.train(
        dict(objective="binary", num_leaves=15, max_bin=63, max_depth=6,
             learning_rate=.10, min_data_in_leaf=leaf, min_data_in_bin=1,
             deterministic=True, force_col_wise=True, seed=seed,
             num_threads=threads, verbosity=-1),
        lgb.Dataset(x, label=target), num_boost_round=40)
    yield "S1-lgbm", lambda a: model.predict(a, num_threads=threads)

    model = CatBoostClassifier(
        loss_function="Logloss", depth=5, iterations=40, learning_rate=.12,
        border_count=64, random_seed=seed, thread_count=threads,
        allow_writing_files=False, verbose=False, task_type="CPU")
    model.fit(x, target)
    yield "S2-cat", lambda a: model.predict_proba(a, thread_count=threads)[:, 1]


def fit_predict(x, y, query, seed=314, threads=3):
    """Fit on supplied labeled windows and return four [len(query), 5] arrays."""
    x, y, query = np.asarray(x, dtype=np.float32), np.asarray(y), np.asarray(query)
    if x.ndim != 2 or not x.size or y.shape != (len(x), 5):
        raise ValueError("Expected nonempty training features and five labels per row")
    if query.ndim != 2 or query.shape[1] != x.shape[1]:
        raise ValueError("Feature count differs between training and scoring")
    if threads < 1 or not np.isfinite(x).all() or not ((y == 0) | (y == 1)).all():
        raise ValueError("Expected finite features, binary targets and positive thread count")
    if any(not np.isfinite(block).all() for _, block in _chunks(query)):
        raise ValueError("Invalid scoring features")

    # A constant head has no split to learn. Preserve its empirical prior
    # without manufacturing rare examples or borrowing a different label.
    prior = y.mean(0, dtype=np.float64).astype(np.float32)
    output = {name: np.broadcast_to(prior, (len(query), 5)).copy() for name in NAMES}
    heads = np.flatnonzero((prior > 0) & (prior < 1))
    if not len(heads) or not len(query) or not (x.max(0) > x.min(0)).any():
        return output
    from sklearn.ensemble import RandomForestClassifier

    leaf = min(32, max(1, len(x) // 100))
    y = y.astype(np.uint8, copy=False)
    for col in heads:
        target = np.ascontiguousarray(y[:, col])
        for name, predict in _boosters(x, target, seed + int(col), threads, leaf):
            for start, block in _chunks(query):
                output[name][start:start + len(block), col] = predict(block)

    # Shared splits give the forest a common representation of the price
    # path. It still estimates each event's own probability in every leaf.
    forest = RandomForestClassifier(
        n_estimators=36, max_depth=9, min_samples_leaf=leaf,
        max_features="sqrt", n_jobs=threads, random_state=seed)
    forest.fit(x, y[:, heads] if len(heads) > 1 else y[:, heads[0]])
    forest.n_jobs = 1  # Fixed accumulation order across calls and machines.
    for start, block in _chunks(query):
        results = forest.predict_proba(block)
        if len(heads) == 1:
            results = [results]
        for col, prob in zip(heads, results, strict=True):
            output["S2-forest"][start:start + len(block), col] = prob[:, 1]
    for values in output.values():
        if not (np.isfinite(values).all() and values.min() >= 0 and values.max() <= 1):
            raise ArithmeticError("Invalid tree probability")
    return output
