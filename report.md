# V1-F paper research for 2026-12-21

546 symbols. V1-E matched forecasts available for 11 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|907|2158|42.03%|0.092717|0.111193|
|A|scratch|898|2094|42.88%|0.092803|0.111193|
|B|pretrained|589|1399|42.10%|0.100675|0.12132|
|B|scratch|610|1439|42.39%|0.100944|0.12132|
|C|pretrained|1543|2925|52.75%|0.084661|0.115297|
|C|scratch|1553|2893|53.68%|0.085174|0.115297|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|4|0|0|0|collecting|
|A|scratch|8|0|0|0|collecting|
|A|adaptive-F|8|0|0|0|collecting|
|A|E-only|5|0|0|0|collecting|
|A|E+F|0|0|0|0|collecting|
|B|pretrained|13|0|0|0|collecting|
|B|scratch|9|0|0|0|collecting|
|B|adaptive-F|9|0|0|0|collecting|
|B|E-only|5|0|0|0|collecting|
|B|E+F|0|0|0|0|collecting|
|C|pretrained|6|0|0|0|collecting|
|C|scratch|9|0|0|0|collecting|
|C|adaptive-F|8|0|0|0|collecting|
|C|E-only|1|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
