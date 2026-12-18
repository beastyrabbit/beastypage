#!/usr/bin/env bash
# Exercise the real setup and DB helper without installing packages or touching Docker.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd -P)"
tmp="$(mktemp -d)"
node_dir="$(dirname "$(node -p "process.execPath")")"
trap 'rm -rf "$tmp"' EXIT
wt="$tmp/feature"
app="$wt/frontend"
mkdir -p "$tmp/main/frontend" "$app/scripts/db"
cp "$repo"/frontend/scripts/db/{local,env}.ts "$app/scripts/db/"
cd "$tmp/main"
printf 'KEEP=value\nDATABASE_URL=main\nexport DATABASE_MIGRATION_URL=main\n' > original
for file in .env.local frontend/.env.local; do
  cp original "$file"
  ln -s "$PWD/$file" "$wt/$file"
done
cat > "$app/.env.database.local" <<'ENV'
DATABASE_LOCAL_PORT=54888
DATABASE_LOCAL_PASSWORD=fixture@localhost/other
DATABASE_URL=stale
DATABASE_MIGRATION_URL=other
ENV
cat > "$tmp/pnpm" <<'PNPM'
#!/bin/sh
if [ "$1" = --silent ]; then shift; fi
case "$2" in
  db:local) shift 2; exec tsx scripts/db/local.ts "$@" ;;
  db:migrate) printf '%s\n' "$DATABASE_URL" "$DATABASE_MIGRATION_URL" > migrated ;;
esac
PNPM
cat > "$tmp/docker" <<'DOCKER'
#!/bin/sh
case "$1" in
  inspect) [ "$MODE" != missing ] && echo true ;;
  port) echo "127.0.0.1:$PORT" ;;
  run) [ -n "$POSTGRES_PASSWORD" ] && touch received-password; exit 1 ;;
esac
DOCKER
chmod +x "$tmp/pnpm" "$tmp/docker"

setup() {
  env -i HOME="$tmp" PATH="$tmp:$node_dir:$repo/frontend/node_modules/.bin:$PATH" \
    DATABASE_URL=inherited DATABASE_MIGRATION_URL=inherited MODE="$1" PORT="$2" \
    bash "$repo/scripts/t3code-worktree-setup.sh" "$3" >"$tmp/log" 2>&1
}

setup running 54888 "$wt"
for file in .env.local frontend/.env.local; do
  cmp original "$file"
  test ! -L "$wt/$file"
  grep -qx 'KEEP=value' "$wt/$file"
  if grep -q main "$wt/$file"; then exit 1; fi
done
url='postgresql://beastypage:fixture%40localhost%2Fother@127.0.0.1:54888/beastypage'
printf '%s\n' "$url" "$url" | cmp - "$app/migrated"
grep -Fxq "DATABASE_URL=$url" "$app/.env.local"

rm "$app/migrated"
if setup running 54999 "$wt"; then exit 1; fi
grep -q 'does not match' "$tmp/log"
test ! -e "$app/migrated"
if grep -q '^DATABASE_URL=' "$app/.env.local"; then exit 1; fi

setup missing 54888 ../feature
test -e "$app/received-password"
test ! -e "$app/migrated"
if grep -q 'fixture@localhost' "$tmp/log"; then exit 1; fi

mv "$app/.env.database.local" settings
ln -s "$PWD/settings" "$app/.env.database.local"
if setup running 54888 "$wt"; then exit 1; fi
grep -q 'linked .env.database.local' "$tmp/log"
test ! -e "$app/migrated"
echo "Worktree setup checks passed."
