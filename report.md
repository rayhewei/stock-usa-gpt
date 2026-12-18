# V1-F paper research for 2026-12-17

548 symbols. V1-E matched forecasts available for 26 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|932|2213|42.11%|0.093184|0.111406|
|A|scratch|888|2071|42.88%|0.093135|0.111406|
|B|pretrained|518|1202|43.09%|0.101346|0.121445|
|B|scratch|556|1298|42.84%|0.100956|0.121445|
|C|pretrained|1475|2634|56.00%|0.085827|0.115479|
|C|scratch|1560|2897|53.85%|0.085644|0.115479|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|50|0|0|0|collecting|
|A|scratch|41|0|0|0|collecting|
|A|adaptive-F|41|0|0|0|collecting|
|A|E-only|11|0|0|0|collecting|
|A|E+F|4|0|0|0|collecting|
|B|pretrained|41|0|0|0|collecting|
|B|scratch|53|0|0|0|collecting|
|B|adaptive-F|53|0|0|0|collecting|
|B|E-only|15|0|0|0|collecting|
|B|E+F|3|0|0|0|collecting|
|C|pretrained|60|0|0|0|collecting|
|C|scratch|57|0|0|0|collecting|
|C|adaptive-F|57|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
