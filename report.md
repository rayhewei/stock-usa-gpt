# V1-F paper research for 2026-12-29

4589 symbols. V1-E matched forecasts available for 62 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|4690|9575|48.98%|0.058113|0.071788|
|A|scratch|4693|9730|48.23%|0.058242|0.071788|
|B|pretrained|2416|4568|52.89%|0.063348|0.07803|
|B|scratch|2618|5088|51.45%|0.063381|0.07803|
|C|pretrained|6693|10310|64.92%|0.050514|0.07314|
|C|scratch|6949|11022|63.05%|0.050334|0.07314|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|4|24|54|3|collecting|
|A|scratch|5|25|53|3|collecting|
|A|adaptive-F|4|25|53|3|collecting|
|A|E-only|28|9|27|3|collecting|
|A|E+F|4|3|4|1|collecting|
|B|pretrained|0|0|0|0|collecting|
|B|scratch|0|0|0|0|collecting|
|B|adaptive-F|0|0|0|0|collecting|
|B|E-only|24|0|0|0|collecting|
|B|E+F|7|0|0|0|collecting|
|C|pretrained|2|33|68|3|collecting|
|C|scratch|1|30|66|3|collecting|
|C|adaptive-F|2|31|67|3|collecting|
|C|E-only|10|0|1|1|collecting|
|C|E+F|0|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
