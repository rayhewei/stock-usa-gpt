#!/usr/bin/env bash
set -euo pipefail
dst=V1/board/work
mkdir -p "$dst/days" V1/organization/work V1/supervisor/private
ref=refs/heads/codex/v1-o-state
git fetch --depth=1 origin refs/heads/codex/v1-h-state
git show FETCH_HEAD:state.json > V1/supervisor/private/state.json
git fetch --depth=1 origin refs/heads/codex/v1-organization-state
for f in ledger.json.gz report.json; do git show "FETCH_HEAD:$f" > "V1/organization/work/$f"; done
prior=()
remote=$(git ls-remote --heads origin "$ref")
if [[ -n "$remote" ]]; then
  git fetch --depth=1 origin "$ref"
  parent=$(git rev-parse FETCH_HEAD)
  prior=(-p "$parent")
  git show "$parent:index.json" > "$dst/index.json"
  git archive "$parent" days | tar -x -C "$dst"
fi
node V1/board/run.cjs
cat "$dst/report.md" >> "$GITHUB_STEP_SUMMARY"
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
export GIT_INDEX_FILE="$RUNNER_TEMP/board-index"
if [[ -n "$remote" ]]; then git read-tree "$parent"; else git read-tree --empty; fi
day=$(node -p "require('./$dst/report.json').day")
for f in index.json report.json board.html report.md "days/$day.json.gz"; do
  blob=$(git hash-object -w "$dst/$f")
  git update-index --add --cacheinfo "100644,$blob,$f"
done
tree=$(git write-tree)
if [[ -n "$remote" && "$tree" == "$(git rev-parse "$parent^{tree}")" ]]; then
  echo 'No changes to board records'
  exit 0
fi
sha=$(git commit-tree "$tree" "${prior[@]}" -m "V1-O supervised research board $GITHUB_RUN_ID")
git push origin "$sha:$ref"
