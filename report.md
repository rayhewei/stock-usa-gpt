# V1-F paper research for 2026-12-30

4569 symbols. V1-E matched forecasts available for 40 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|3825|7746|49.38%|0.058165|0.071371|
|A|scratch|3897|7753|50.26%|0.058171|0.071371|
|B|pretrained|2884|6233|46.27%|0.062275|0.077466|
|B|scratch|2928|5997|48.82%|0.062349|0.077466|
|X|pretrained|7244|12076|59.99%|0.050076|0.072631|
|X|scratch|7279|12248|59.43%|0.04963|0.072631|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category X uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|54|215|522|4|collecting|
|A|scratch|60|212|500|4|collecting|
|A|adaptive-F|60|212|500|4|collecting|
|A|E-only|16|58|167|4|collecting|
|A|E+F|1|13|26|2|collecting|
|B|pretrained|0|0|0|0|collecting|
|B|scratch|0|0|0|0|collecting|
|B|adaptive-F|0|0|0|0|collecting|
|B|E-only|14|0|0|0|collecting|
|B|E+F|0|0|0|0|collecting|
|X|pretrained|73|321|700|4|collecting|
|X|scratch|92|319|719|4|collecting|
|X|adaptive-F|92|319|701|4|collecting|
|X|E-only|10|6|25|2|collecting|
|X|E+F|2|1|3|1|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
