set -euo pipefail
ref=$1
shift
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
export GIT_INDEX_FILE="$RUNNER_TEMP/supervisor-index"
git read-tree --empty
for name in "$@"; do
  blob=$(git hash-object -w "V1/supervisor/private/$name")
  git update-index --add --cacheinfo "100644,$blob,$name"
done
args=()
if git rev-parse --verify -q refs/supervisor/prior >/dev/null; then
  args=(-p "$(git rev-parse refs/supervisor/prior)")
fi
sha=$(git commit-tree "$(git write-tree)" "${args[@]}" -m "V1-H audit $GITHUB_RUN_ID")
git push origin "$sha:$ref"
