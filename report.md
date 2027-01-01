# V1-F paper research for 2026-12-31

4008 symbols. V1-E matched forecasts available for 119 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|5055|10300|49.08%|0.077216|0.093773|
|A|scratch|5305|11209|47.33%|0.077215|0.093773|
|B|pretrained|4307|9378|45.93%|0.083501|0.101542|
|B|scratch|3911|8345|46.87%|0.083513|0.101542|
|X|pretrained|9613|16646|57.75%|0.069761|0.097934|
|X|scratch|8305|13360|62.16%|0.069191|0.097934|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category X uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|57|217|532|5|collecting|
|A|scratch|58|213|506|5|collecting|
|A|adaptive-F|58|213|506|5|collecting|
|A|E-only|35|61|210|5|collecting|
|A|E+F|2|13|27|3|collecting|
|B|pretrained|6|0|0|0|collecting|
|B|scratch|2|0|0|0|collecting|
|B|adaptive-F|4|0|0|0|collecting|
|B|E-only|39|0|0|0|collecting|
|B|E+F|3|0|0|0|collecting|
|X|pretrained|101|324|709|5|collecting|
|X|scratch|65|320|725|5|collecting|
|X|adaptive-F|65|322|710|5|collecting|
|X|E-only|45|14|44|3|collecting|
|X|E+F|0|4|8|2|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
