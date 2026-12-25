# V1-F paper research for 2026-12-24

4605 symbols. V1-E matched forecasts available for 125 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|4720|9768|48.32%|0.058613|0.072408|
|A|scratch|4920|10368|47.45%|0.058736|0.072408|
|B|pretrained|2894|6005|48.19%|0.064269|0.078937|
|B|scratch|3106|6436|48.26%|0.064089|0.078937|
|C|pretrained|6892|10915|63.14%|0.051513|0.074016|
|C|scratch|7374|12575|58.64%|0.051089|0.074016|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|11|21|47|1|collecting|
|A|scratch|8|19|38|1|collecting|
|A|adaptive-F|9|19|38|1|collecting|
|A|E-only|72|3|11|1|collecting|
|A|E+F|2|3|4|1|collecting|
|B|pretrained|1|0|0|0|collecting|
|B|scratch|2|0|0|0|collecting|
|B|adaptive-F|3|0|0|0|collecting|
|B|E-only|46|0|0|0|collecting|
|B|E+F|8|0|0|0|collecting|
|C|pretrained|9|30|57|1|collecting|
|C|scratch|15|27|54|1|collecting|
|C|adaptive-F|14|27|54|1|collecting|
|C|E-only|7|0|0|0|collecting|
|C|E+F|3|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
