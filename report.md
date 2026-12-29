# V1-F paper research for 2026-12-28

4593 symbols. V1-E matched forecasts available for 100 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|5140|11036|46.57%|0.058249|0.072087|
|A|scratch|5040|10853|46.44%|0.058263|0.072087|
|B|pretrained|3907|8835|44.22%|0.063442|0.07851|
|B|scratch|3707|8289|44.72%|0.063353|0.07851|
|C|pretrained|6677|10214|65.37%|0.050923|0.073594|
|C|scratch|6618|10106|65.49%|0.050734|0.073594|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|8|23|50|2|collecting|
|A|scratch|8|22|45|2|collecting|
|A|adaptive-F|6|22|45|2|collecting|
|A|E-only|42|7|22|2|collecting|
|A|E+F|4|3|4|1|collecting|
|B|pretrained|14|0|0|0|collecting|
|B|scratch|8|0|0|0|collecting|
|B|adaptive-F|18|0|0|0|collecting|
|B|E-only|45|0|0|0|collecting|
|B|E+F|6|0|0|0|collecting|
|C|pretrained|2|32|62|2|collecting|
|C|scratch|1|28|57|2|collecting|
|C|adaptive-F|1|29|59|2|collecting|
|C|E-only|13|0|0|0|collecting|
|C|E+F|0|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
