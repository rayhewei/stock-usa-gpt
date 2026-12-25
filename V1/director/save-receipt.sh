#!/usr/bin/env bash
# Separate monitor and ensemble histories avoid races between their schedules.
set -euo pipefail
case "$1" in monitor|ensemble) ;; *) exit 2 ;; esac
ref="refs/heads/codex/v1-receipts-$1"
# The monitor checkout disables credential persistence. The ensemble publish
# job uses its existing authenticated checkout.
if [[ -n "${GH_TOKEN:-}" ]]; then
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader
  export GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)"
fi
remote=$(git ls-remote --heads origin "$ref")
args=()
if [[ -n "$remote" ]]; then
  git fetch --no-tags --depth=1 origin "$ref"
  git show FETCH_HEAD:receipts.json > prior-receipts.json
  args=(-p "$(git rev-parse FETCH_HEAD)")
else
  echo '[]' > prior-receipts.json
fi
node V1/director/receipt-sync.cjs append "$1"
if cmp -s prior-receipts.json receipts.json; then exit 0; fi
export GIT_INDEX_FILE="$RUNNER_TEMP/receipts-$1"
git read-tree --empty
blob=$(git hash-object -w receipts.json)
git update-index --add --cacheinfo "100644,$blob,receipts.json"
sha=$(git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
  commit-tree "$(git write-tree)" "${args[@]}" -m "Record $1 signal evidence $GITHUB_RUN_ID")
git push origin "$sha:$ref"
