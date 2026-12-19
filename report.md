# V1-F paper research for 2026-12-18

546 symbols. V1-E matched forecasts available for 28 ticker/category pairs.

## 2026 retrospective results

|Category|Training|Hits|Trials|Hit rate|Brier score|Constant baseline Brier|
|---|---|---:|---:|---:|---:|---:|
|A|pretrained|895|2135|41.92%|0.09274|0.111222|
|A|scratch|885|2072|42.71%|0.092827|0.111222|
|B|pretrained|588|1395|42.15%|0.100702|0.121334|
|B|scratch|608|1432|42.46%|0.100973|0.121334|
|C|pretrained|1538|2907|52.91%|0.084684|0.115382|
|C|scratch|1545|2867|53.89%|0.085201|0.115382|

Lower Brier scores mean smaller probability errors. The 40% screen is for paper research. Category C uses the first crossing and counts either side as a hit.

## Frozen forward results

|Category|Strategy|New|Hits|Settled|Dates|Status|
|---|---|---:|---:|---:|---:|---|
|A|pretrained|3|0|0|0|collecting|
|A|scratch|7|0|0|0|collecting|
|A|adaptive-F|7|0|0|0|collecting|
|A|E-only|11|0|0|0|collecting|
|A|E+F|0|0|0|0|collecting|
|B|pretrained|8|0|0|0|collecting|
|B|scratch|4|0|0|0|collecting|
|B|adaptive-F|3|0|0|0|collecting|
|B|E-only|17|0|0|0|collecting|
|B|E+F|0|0|0|0|collecting|
|C|pretrained|5|0|0|0|collecting|
|C|scratch|3|0|0|0|collecting|
|C|adaptive-F|5|0|0|0|collecting|

No Slack delivery from V1-F. Forward results are separate from historical model selection.
