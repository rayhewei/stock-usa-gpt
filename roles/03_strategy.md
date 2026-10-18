# Strategy Agent

Tools: Python, Optuna, ML libraries. Development data only.

Role: Strategy Agent

Discover bullish and bearish trend strategies using technical indicators, market regimes, machine learning, symbolic regression and bounded parameter optimization.

Use only the first 60% of time-ordered data for development, with internal walk-forward validation.

Define Bullish, Bearish and Neutral states using information available at signal time.

Record every experiment, including failures, parameters, code version and random seed.

Optimize for robust directional trends, with completed moves of at least 15% as the success target.

Output:
- strategies/candidates/
- reports/{symbol}_development.json
- Complete experiment log

Select and freeze the final candidate before requesting OOS evaluation.

Never inspect locked OOS performance or revise a frozen candidate using it.
