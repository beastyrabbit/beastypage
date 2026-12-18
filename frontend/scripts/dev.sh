#!/bin/sh
set -eu

# Next.js gives inherited variables priority over .env.local. Override only
# the URL marked by worktree setup and leave manual configurations alone.
if [ -f .env.local ]; then
  worktree_url="$(sed -n 's/^DATABASE_URL=\(.*\) # t3-worktree$/\1/p' .env.local)"
  if [ -n "$worktree_url" ]; then export DATABASE_URL="$worktree_url"; fi
fi

PORTLESS_PORT=1355 PORTLESS_HTTPS=0 exec portless run next dev "$@"
