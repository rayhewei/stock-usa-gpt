#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
dir=V1/vision/work
mkdir -p "$dir"
ref=refs/heads/codex/v1-vision-state
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader
export GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)"
unset GH_TOKEN
prior=()
remote=$(git ls-remote --heads origin "$ref")
if [[ -n "$remote" ]]; then
  git fetch --depth=1 origin "$ref"
  prior=(-p "$(git rev-parse FETCH_HEAD)")
  for f in ledger.json.gz experiment.json report.json; do
    git show "FETCH_HEAD:$f" > "$dir/$f"
  done
fi
day=$(node -p "require('./V1/calendar.cjs').latest()")
[[ "$day" == "$(node -p "require('./V1/summary.json').day")" ]]
if [[ -s "$dir/report.json" ]]; then
  if [[ "$(node -p "require('./$dir/report.json').day")" == "$day" ]]; then
    echo "Vision slate already frozen for $day"
    exit 0
  fi
fi
if [[ "$1" == live ]]; then
  # No training or delay to Slack during the paper phase.
  if [[ ! -s "$dir/report.json" ]] || ! node -e "process.exit(require('./$dir/report.json').stats.some(s=>s.pass)?0:1)"; then
    echo 'Vision remains in paper testing'
    exit 0
  fi
fi
unset GIT_CONFIG_COUNT
node --test V1/vision/contest.test.cjs
node V1/vision/prepare.cjs
python3 -m venv "$RUNNER_TEMP/vision-env"
py="$RUNNER_TEMP/vision-env/bin/python"
"$py" -m pip install --quiet --only-binary=:all: numpy==2.3.5
"$py" -m pip install --quiet --only-binary=:all: torch==2.7.1+cpu --index-url https://download.pytorch.org/whl/cpu
"$py" V1/vision/test_model.py
"$py" -u V1/vision/model.py
node V1/vision/contest.cjs
export GIT_CONFIG_COUNT=1
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
export GIT_INDEX_FILE="$RUNNER_TEMP/vision-index"
git read-tree --empty
for f in ledger.json.gz report.json experiment.json scores.json; do
  blob=$(git hash-object -w "$dir/$f")
  git update-index --add --cacheinfo "100644,$blob,$f"
done
sha=$(git commit-tree "$(git write-tree)" "${prior[@]}" -m "V1-I prospective chart contest $day")
git push origin "$sha:$ref"
echo "V1-I recorded the $day slate" >> "$GITHUB_STEP_SUMMARY"
