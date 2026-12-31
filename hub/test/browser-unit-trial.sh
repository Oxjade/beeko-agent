# Runs inside of the throw-away system, as root. $1: Node.js. Every line that begins with "ok" was looked at.
set -u
NODE=$1 BAD=
ok() { echo "ok - $*"; }
no() { echo "NOT OK - $*"; BAD=1; }
is() { what=$1; shift; if "$@" >/dev/null 2>&1; then ok "$what"; else no "$what"; fi; }
isnt() { what=$1; shift; if "$@" >/dev/null 2>&1; then no "$what"; else ok "$what"; fi; }
finish() { [ -n "$BAD" ] && journalctl -o cat --no-pager -n 40 -u 'beeko*'; if [ -n "$BAD" ]; then echo bad; else echo fine; fi > /lab/out/end.new; mv /lab/out/end.new /lab/out/end; exit 0; }
systemctl --version | head -n 1

# What install.sh leaves behind, as far as the browser needs it.
useradd --system --user-group --home-dir /var/lib/beeko --shell /usr/sbin/nologin beeko
install -d -o beeko -g beeko -m 700 /var/lib/beeko; echo secret > /var/lib/beeko/model.json; echo BEEKO_BROWSER=no > /etc/beeko.env; echo KEY=secret >> /etc/beeko.env; chmod 600 /etc/beeko.env
rm -rf /opt/beeko; mkdir -p /opt/beeko; cp -r /lab/repo/server /lab/repo/shared /lab/repo/brand.json /opt/beeko/; mkdir /opt/beeko/hub; cp -r /lab/repo/hub/src /lab/repo/hub/package.json /opt/beeko/hub/; cp /lab/repo/hub/test/browser-unit.mjs /opt/beeko/hub/
sed -e "s|@NODE@|$NODE|" -e "s|^ExecStart=.*|ExecStart=$NODE --disable-warning=ExperimentalWarning /opt/beeko/hub/browser-unit.mjs|" -e 's/^Type=notify/Type=exec/' -e '/^NotifyAccess/d' -e '/^Restart/d' /opt/beeko/server/beeko.service > /etc/systemd/system/beeko.service
mkdir -p /etc/systemd/system/beeko.service.d; printf '[Service]\nStandardOutput=append:/lab/out/hub.txt\nStandardError=append:/lab/out/hub.txt\n' > /etc/systemd/system/beeko.service.d/lab.conf
systemctl daemon-reload; systemctl start beeko.service
before=$(systemctl show -p MainPID --value beeko.service)

echo '--- sudo beeko browser'
sh /opt/beeko/server/browser.sh --yes || no 'browser.sh ended with an error'
is 'the socket listens' systemctl is-active beeko-browser.socket
is 'beeko is in the group of the browser' sh -c 'id -nG beeko | grep -qw beeko-browser'
now=$(systemctl show -p MainPID --value beeko.service)
[ "$now" != "$before" ] && ok 'beeko.service was started again, because of its new group' || no 'beeko.service was started again'
isnt 'the choice to leave it out is gone' grep -q BEEKO_BROWSER /etc/beeko.env
is 'and the rest of the settings is there' grep -q KEY=secret /etc/beeko.env
[ "$(stat -c '%U:%G %a' /var/lib/beeko-browser/program /var/lib/beeko-browser/profile /var/lib/beeko-browser/files /run/beeko-browser /run/beeko-browser.sock | tr '\n' ' ')" = 'beeko:beeko 755 beeko-browser:beeko-browser 700 beeko:beeko-browser 2770 beeko:beeko-browser 2750 beeko:beeko 600 ' ] && ok 'the folders belong to whom they should' || no 'the folders belong to whom they should'
isnt 'another user cannot ask for a browser' setpriv --reuid nobody --clear-groups "$NODE" -e "require('net').connect('/run/beeko-browser.sock').on('connect', () => process.exit(0)).on('error', () => process.exit(1))"

echo '--- and once more'
sh /opt/beeko/server/browser.sh --yes || no 'browser.sh ended with an error'
[ "$(systemctl show -p MainPID --value beeko.service)" = "$now" ] && ok 'this time beeko.service stayed' || no 'this time beeko.service stayed'
systemd-analyze verify /etc/systemd/system/beeko-browser@.service /etc/systemd/system/beeko-browser.socket 2>&1 | grep beeko-browser && no 'the units have a fault' || ok 'the units have no fault'

echo '--- the hub, inside of beeko.service'
install -d -o beeko -g beeko -m 755 /var/lib/beeko-browser/program/153-01234567; cp -r /lab/program/. /var/lib/beeko-browser/program/153-01234567/; ln -s 153-01234567 /var/lib/beeko-browser/program/now; chown -Rh beeko:beeko /var/lib/beeko-browser/program
touch /var/lib/beeko/go
for i in $(seq 60); do [ -e /var/lib/beeko/open ] || [ -e /var/lib/beeko/over ] && break; sleep 1; done
# From inside of the unit, as somebody who has already broken out of the page and of the browser.
P=$(pgrep -o -u beeko-browser -f chrome-headless-shell); PORT=$(cat /var/lib/beeko/open)
inside() { nsenter -t "$P" -m -n setpriv --reuid beeko-browser --regid beeko-browser --clear-groups "$@"; }
is 'the trial itself can look from inside' inside /bin/true
KNOCK="require('net').connect($PORT, '127.0.0.1').on('connect', () => process.exit(0)).on('error', () => process.exit(1))"
is 'another program of this server listens on 127.0.0.1' "$NODE" -e "$KNOCK"
isnt 'from inside it is not there' inside "$NODE" -e "$KNOCK"
isnt 'there is no network but its own' inside sh -c 'grep -v "lo:" /proc/net/dev | grep ":"'
isnt 'there is no folder of Beeko' inside ls /var/lib/beeko
isnt 'and no settings of Beeko' inside cat /etc/beeko.env
isnt 'it cannot write its own program' inside touch /var/lib/beeko-browser/program/x
isnt 'it cannot write anywhere else' inside sh -c 'touch /etc/x || touch /opt/beeko/x || touch /var/lib/x'
ROOT_NS=$(readlink "/proc/$P/ns/user"); PAGE=$(pgrep -u beeko-browser -f 'type=renderer' | head -n 1)
[ -n "$PAGE" ] && [ "$(readlink "/proc/$PAGE/ns/user")" != "$ROOT_NS" ] && grep -q '^Seccomp:.*2' "/proc/$PAGE/status" && [ "$(sed -n 's/^NSpid:.*\t//p' "/proc/$PAGE/status")" != "$PAGE" ] && ok 'a page runs in the sandbox of the browser' || no 'a page runs in the sandbox of the browser'
for one in $(pgrep -u beeko-browser); do cat "/proc/$one/smaps_rollup" 2>/dev/null; done | awk '/^Pss:/ { s += $2 } END { printf "   memory with one small page: %d MB\n", s / 1024 }'
touch /var/lib/beeko/looked
for i in $(seq 60); do [ -e /var/lib/beeko/over ] && break; sleep 1; done
cat /lab/out/hub.txt
grep -q '^NOT OK' /lab/out/hub.txt && BAD=1
[ -e /var/lib/beeko/over ] && ok 'the hub came to its end' || no 'the hub came to its end'
sleep 1
isnt 'nothing of the browser is left' pgrep -u beeko-browser
[ -z "$(ls -A /var/lib/beeko-browser/profile)" ] && ok 'and nothing of the sites' || no 'and nothing of the sites'

echo '--- sudo beeko browser --uninstall'
sh /opt/beeko/server/browser.sh --uninstall --yes || no 'it ended with an error'
for gone in /var/lib/beeko-browser /run/beeko-browser /run/beeko-browser.sock /etc/systemd/system/beeko-browser.socket /etc/systemd/system/beeko-browser@.service; do isnt "$gone is gone" test -e "$gone"; done
isnt 'the user is gone' getent passwd beeko-browser
isnt 'the group is gone' getent group beeko-browser
is 'Beeko itself still runs' systemctl is-active beeko.service
finish
