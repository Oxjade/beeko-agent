#!/bin/bash
# The unit of the browser under a real systemd: a throw-away copy of this system in memory, with systemd as process 1 of its own namespaces. Nothing of it is left afterwards.
#   sudo bash hub/test/browser-unit.test.sh [FOLDER WITH chrome-headless-shell]
# It runs the real server/browser.sh twice, asks the socket for a browser as the user beeko, and takes everything away again. What it looks at stands in browser-unit.mjs.
set -eu
HERE=$(cd "$(dirname "$0")/../.." && pwd -P)
PROGRAM=${1:-/opt/pw-browsers/headless_shell_as_downloaded}
skip() { echo "skipped: $*"; exit 0; }
[ "$(id -u)" = 0 ] || skip 'this needs root'
[ -x "$PROGRAM/chrome-headless-shell" ] || skip "there is no chrome-headless-shell in $PROGRAM"
SYSTEMD=$(ls /lib/systemd/systemd /usr/lib/systemd/systemd 2>/dev/null | head -n 1) || true
[ -n "$SYSTEMD" ] || skip 'this system has no systemd'
GROUPS_AT=$(awk '$3 == "cgroup2" { print $2; exit }' /proc/mounts)
[ -n "$GROUPS_AT" ] && [ -w "$GROUPS_AT/cgroup.procs" ] || skip 'the control groups cannot be used here'
NODE=$(readlink -f "$(command -v node)")

LAB=$(mktemp -d "${TMPDIR:-/tmp}/beeko-unit.XXXXXX") BRANCH=$GROUPS_AT/beeko-unit-$$ BOOT=
mkdir "$LAB/sys" "$LAB/out" "$LAB/repo" "$LAB/program"; chmod 755 "$LAB"; chmod 777 "$LAB/out"
end() { # Only this systemd ends, and only this branch goes.
  if [ -n "$BOOT" ]; then for one in $(pgrep -P "$BOOT" || true); do kill -KILL "$one" 2>/dev/null || true; done; wait "$BOOT" 2>/dev/null || true; fi
  for i in 1 2 3 4 5; do find "$BRANCH" -depth -type d -exec rmdir {} + 2>/dev/null || true; [ -e "$BRANCH" ] || break; sleep 0.5; done
  rm -rf "${LAB:?}"
}
trap end EXIT; trap 'exit 1' INT TERM HUP
mkdir "$BRANCH"

export LAB HERE PROGRAM SYSTEMD NODE BRANCH
bash -c 'echo $$ > "$BRANCH/cgroup.procs"; exec unshare --net --mount --pid --fork --uts --ipc --cgroup --kill-child bash -eu "$HERE/hub/test/browser-unit-boot.sh"' > "$LAB/out/boot.txt" 2>&1 & BOOT=$!
for i in $(seq "${SECONDS_AT_MOST:-150}"); do [ -e "$LAB/out/end" ] && break; kill -0 "$BOOT" 2>/dev/null || break; sleep 1; done
cat "$LAB/out/trial.txt" 2>/dev/null || cat "$LAB/out/boot.txt"
[ "$(cat "$LAB/out/end" 2>/dev/null)" = fine ] || { echo 'not ok'; exit 1; }
