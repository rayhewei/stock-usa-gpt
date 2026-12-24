# V1-F paper research for 2026-12-23

4593 symbols. V1-E matched forecasts available for 95 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|4197|8536|49.17%|0.05891|0.072216|
|A|scratch|3746|7291|51.38%|0.059107|0.072216|
|B|pretrained|2894|6308|45.88%|0.063136|0.078781|
|B|scratch|2978|6418|46.40%|0.06323|0.078781|
|C|pretrained|7344|11913|61.65%|0.051357|0.073812|
|C|scratch|6339|9588|66.11%|0.051163|0.073812|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|10|0|0|0|collecting|
|A|scratch|6|0|0|0|collecting|
|A|adaptive-F|6|0|0|0|collecting|
|A|E-only|43|0|0|0|collecting|
|A|E+F|1|0|0|0|collecting|
|B|pretrained|18|0|0|0|collecting|
|B|scratch|11|0|0|0|collecting|
|B|adaptive-F|17|0|0|0|collecting|
|B|E-only|33|0|0|0|collecting|
|B|E+F|5|0|0|0|collecting|
|C|pretrained|9|0|0|0|collecting|
|C|scratch|6|0|0|0|collecting|
|C|adaptive-F|9|0|0|0|collecting|
|C|E-only|19|0|0|0|collecting|
|C|E+F|5|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
