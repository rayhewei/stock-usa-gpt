# StockUsaGPT standing instructions

Apply [the persistent ticker policy](V1/ticker-policy.txt) to all current and future research agents, supervisors, monitors, reports and versions of this project. Preserve it across restarts, retraining, agent reorganizations and deployments unless the user explicitly changes it.

- One method with accuracy strictly above 90% for a ticker qualifies that ticker in the relevant category and evidence set. Other tickers' performance has no bearing on that decision. A second method is optional.
- Record the method, category, applicable direction, hits and completed predictions. Count each ticker once per category. Keep historical screens, completed prospective results and live alert eligibility distinct. Combined methods need their own evidence.
- Keep the full StockTicker.txt roster and shared StockData. Refresh prices and share volumes so tickers can reenter. New research and monitoring require a US-listed optionable underlying, a closing price strictly above $3 and trading volume strictly above 100,000 shares on the same latest completed US session. Retain US-listed ETFs. Exclude stale or incomplete bars.
- Preserve existing live evidence requirements, forecast timing, verified prices and duplicate prevention. Never backdate a forecast or place a trade.
- When changing qualification logic, test a successful single method, a weaker second method, an unrelated losing ticker, and the exact 90% boundary.
