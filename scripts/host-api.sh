#!/bin/sh
# Puts the backend online for the first time: a free database at Turso, and a free server at Render that
# runs what is on GitHub. It needs both of their command-line tools, signed in. After this, Render runs
# every new version by itself as soon as it is pushed.
set -eu

name=lionmouth
command -v turso >/dev/null || PATH="$HOME/.turso:$PATH"

cd "$(dirname "$0")"
if [ "$(git ls-remote origin refs/heads/main | cut -f1)" != "$(git rev-parse HEAD)" ]; then
  echo "Render runs what is on GitHub, and that isn't what is here. Push main first." >&2
  exit 1
fi
if render services --output json | grep -q "\"name\": *\"$name-api\""; then
  echo "Render has $name-api already. It runs every new version by itself." >&2
  exit 1
fi

# Render's server is in Frankfurt, so the best place for the database is there, or else in Europe. An
# account that keeps its databases in groups somewhere else gets this one there too.
if ! turso db show "$name" >/dev/null 2>&1; then
  group=$(turso group list | awk '
    NR == 1 || NF < 2 { next }
    { rank = $2 == "aws-eu-central-1" ? 3 : $2 ~ /^aws-eu-/ ? 2 : 1 }
    rank > best { best = rank; name = $1 }
    END { print name }
  ')
  if [ -n "$group" ]; then
    turso db create "$name" --group "$group" --wait
  else
    turso db create "$name" --location aws-eu-west-1 --wait
  fi
fi
# On lines of their own, because the script only stops for a command that fails if it stands alone.
url=$(turso db show "$name" --url)
token=$(turso db tokens create "$name")
[ -n "$url" ] && [ -n "$token" ]

# Render keeps the token. It is never shown, or written to a file here.
render services create \
  --type web_service \
  --name "$name-api" \
  --repo https://github.com/AduAkorful/lionmouth \
  --branch main \
  --auto-deploy \
  --region frankfurt \
  --plan free \
  --runtime node \
  --build-command "pnpm install --frozen-lockfile --prod=false --filter @lionmouth/api... && pnpm --filter @lionmouth/shared build" \
  --start-command "node --disable-warning=ExperimentalWarning apps/api/src/main.ts" \
  --health-check-path /api/health \
  --build-filter-path "apps/api/**" \
  --build-filter-path "packages/shared/**" \
  --build-filter-path pnpm-lock.yaml \
  --build-filter-path .node-version \
  --env-var "TURSO_DATABASE_URL=$url" \
  --env-var "TURSO_AUTH_TOKEN=$token" \
  --env-var VISITOR_HEADER=CF-Connecting-IP \
  --confirm \
  --output text >/dev/null
services=$(render services --output json)
if ! echo "$services" | SERVICE="$name-api" node -e '
  const all = JSON.parse(require("node:fs").readFileSync(0, "utf8")).map((one) => one.service ?? one);
  const { autoDeploy } = all.find(({ name }) => name === process.env.SERVICE) ?? {};
  process.exit(autoDeploy === "yes" ? 0 : 1);
'; then
  echo "Render says it won't run new versions by itself. Turn on Auto-Deploy in its settings." >&2
fi
echo "The backend is being built. It will be at https://$name-api.onrender.com/api/health"
