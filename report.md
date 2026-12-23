# V1-F paper research for 2026-12-22

5852 symbols. V1-E matched forecasts available for 318 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|11199|23022|48.64%|0.081941|0.103355|
|A|scratch|11315|22977|49.24%|0.081905|0.103355|
|B|pretrained|7537|17106|44.06%|0.088681|0.11207|
|B|scratch|8078|18788|43.00%|0.088615|0.11207|
|C|pretrained|18300|31001|59.03%|0.074132|0.112443|
|C|scratch|18504|31656|58.45%|0.0742|0.112443|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|486|0|0|0|collecting|
|A|scratch|465|0|0|0|collecting|
|A|adaptive-F|465|0|0|0|collecting|
|A|E-only|145|0|0|0|collecting|
|A|E+F|24|0|0|0|collecting|
|B|pretrained|638|0|0|0|collecting|
|B|scratch|706|0|0|0|collecting|
|B|adaptive-F|637|0|0|0|collecting|
|B|E-only|149|0|0|0|collecting|
|B|E+F|83|0|0|0|collecting|
|C|pretrained|653|0|0|0|collecting|
|C|scratch|675|0|0|0|collecting|
|C|adaptive-F|655|0|0|0|collecting|
|C|E-only|24|0|0|0|collecting|
|C|E+F|3|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
