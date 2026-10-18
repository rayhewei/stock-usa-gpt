"""Write a reproducible, unapproved calendar plan without reading market prices."""
from datetime import datetime,timezone
import hashlib
import json
from pathlib import Path
import sys
import yaml
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from src.prospective_collection import partition_plan


def main():
    paths=['config/prospective_collection.yaml','config/research_rules.yaml','config/two_stage_research.yaml']
    values=[yaml.safe_load((ROOT/p).read_text()) for p in paths]
    plan=partition_plan(*values)
    plan['source_sha256']={p:hashlib.sha256((ROOT/p).read_bytes()).hexdigest() for p in paths}
    plan['created_at']=datetime.now(timezone.utc).isoformat()
    plan['symbols']=values[0]['symbols']
    plan['activation_approved']=False
    directory=ROOT/'reports/prospective_plan'/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    directory.mkdir(parents=True,exist_ok=False)
    (directory/'plan.json').write_text(json.dumps(plan,indent=2),encoding='utf-8')
    text=f'''# Prospective collection plan — proposal

No historical prices, reserved selection results or locked OOS results were read.
No approval, collection, strategy success or active schedule is implied.

| Partition | Sessions | Dates |
|---|---:|---|
| Research | {plan['research_count']} | {plan['collection_start']} through {plan['research_end']} |
| Reserved development selection | {plan['selection_count']} | {plan['selection_start']} through {plan['development_end']} |
| Locked OOS | {plan['oos_count']} | {plan['oos_start']} through {plan['collection_end']} |

The original 60/40 split is preserved. Embargo/purging can reduce usable research
observations. Dates are exchange-calendar projections, not observed data. The
500-session budget needs preregistration approval before research and can still
produce insufficient evidence or no qualified strategy.

1. Approve the fixed cohort/protocol before research; preserve legacy exposure logs.
2. Deploy the append-only collector on GitHub's default branch. Connect a
   separate private archive repository with a Data-only credential, then enable
   STOCKGPT_COLLECTION_ENABLED after reviewing the workflow.
3. Connect an independent price/actions source and point-in-time issuer notices.
4. Keep selection/OOS in storage the Strategy role cannot read. Track each
   publication, revision, first observation, provider timestamp and SHA256.
5. Data approval requires complete sessions, action reconciliation, point-in-time
   earnings coverage and actual quality reports. Collection never bypasses it.
6. Run AA's two research stages on approved discovery data. Freeze finalists;
   compare once on reserved development selection; freeze the winner.
7. Independent Validation consumes OOS once. Preserve rejections, report sample
   uncertainty, and require explicit monitoring approval for a qualified model.
8. Complete the authorized ChatGPT-to-Slack relay with durable send receipts
   before activating notifications. Do not substitute another Slack app.

Implementation/run commands and feed contract: src/MONITORING.md.
'''
    (directory/'plan.md').write_text(text,encoding='utf-8')
    print(json.dumps({'status':plan['status'],'report':str(directory/'plan.md'),'plan':plan}))


if __name__=='__main__': main()
