"""Explicit TRAINING-ONLY event labels; never decision features or strategy exits."""
import numpy as np
import pandas as pd


def price_events(features, atr_threshold=1.):
    """Causal symmetric log-return CUSUM, thresholded by observed ATR fraction."""
    if not .1 <= atr_threshold <= 10:
        raise ValueError('ATR event threshold outside [0.1, 10]')
    if 'atr_fraction' not in features:
        raise ValueError('Approved ATR fraction required')
    scores = pd.Series(0., index=features.index)
    positive = negative = 0.
    returns = np.log(features.price_close).diff()
    for date, value in returns.items():
        threshold = features.loc[date, 'atr_fraction']*atr_threshold
        if not np.isfinite(value) or not np.isfinite(threshold) or threshold <= 0:
            continue
        positive = max(0., positive+value)
        negative = min(0., negative+value)
        if max(positive, -negative) >= threshold:
            scores.loc[date] = 1 if positive > -negative else -1
            positive = negative = 0.
    return scores


def training_event_labels(features, rules, *, horizon=10, atr_threshold=1.):
    """Next-open hypothetical barrier outcomes, entirely within supplied training.

    15% profit and 8% adverse barriers derive from the existing classification
    values. These are label definitions, NOT exits in an evaluated strategy.
    Same-bar ambiguity is conservatively failure. Unknown tail is left unlabeled.
    Returns directional target (event side if success, zero otherwise), end date,
    and explicit event ledger. This helper cannot load market data.
    """
    if type(horizon) is not int or not 1 <= horizon <= 60:
        raise ValueError('Label horizon outside [1, 60]')
    if 'price_open' not in features:
        raise ValueError('Next-session open required for event labels')
    side = price_events(features, atr_threshold)
    target = pd.Series(np.nan, index=features.index)
    ends = pd.Series(pd.NaT, index=features.index, dtype='datetime64[ns]')
    profit = rules['classification']['success_min_directional_move']
    adverse = rules['classification']['partial_min_directional_move']
    rows = []
    for p in np.flatnonzero(side.to_numpy()):
        record = dict(session=str(features.index[p]), side=int(side.iloc[p]), status='CENSORED',
                      entry_session=None, end_session=None, outcome=None, ambiguous=False)
        # Do not shorten labels for the end of a training fold.
        if p+horizon >= len(features):
            rows.append(record)
            continue
        entry = float(features.price_open.iloc[p+1])
        if not np.isfinite(entry) or entry <= 0:
            raise ValueError('Invalid hypothetical event entry open')
        direction = int(side.iloc[p])
        upper = entry*(1+profit) if direction == 1 else entry/(1-adverse)
        lower = entry*(1-adverse) if direction == 1 else entry/(1+profit)
        outcome, end, ambiguous = 0, p+horizon, False
        for q in range(p+1, p+horizon+1):
            # Opening gaps establish an ordering before the intraday extremes.
            opening = features.price_open.iloc[q]
            if opening >= upper or opening <= lower:
                outcome = int((opening >= upper) if direction == 1 else (opening <= lower))
                end = q
                break
            hit_upper = features.price_high.iloc[q] >= upper
            hit_lower = features.price_low.iloc[q] <= lower
            if hit_upper or hit_lower:
                ambiguous = bool(hit_upper and hit_lower)
                outcome = int(not ambiguous and (hit_upper if direction == 1 else hit_lower))
                end = q
                break
        target.iloc[p] = direction if outcome else 0
        ends.iloc[p] = features.index[end]
        record.update(status='COMPLETED_LABEL', entry_session=str(features.index[p+1]),
                      end_session=str(features.index[end]), outcome=outcome, ambiguous=ambiguous)
        rows.append(record)
    return target, ends, pd.DataFrame(rows, columns=['session','side','status','entry_session','end_session','outcome','ambiguous'])
