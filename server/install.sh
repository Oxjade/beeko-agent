#!/bin/sh
# Installs Beeko from this folder as a systemd service with a user of its own. It downloads nothing except the packages it names, and it shows what it will do before it does it.
#   sudo sh server/install.sh --url https://beeko.example.com     your own domain, behind a reverse proxy with HTTPS
#   sudo sh server/install.sh --address 100.101.102.103           a private network such as Tailscale, WireGuard or OpenVPN
#   sudo sh server/install.sh                                     at home, in the local network
#   sudo sh server/install.sh --join                              this machine belongs to a Beeko on another one. It asks for the line from your phone
# The same command again updates it. What you do not name stays as it was, and an empty value such as --url "" takes it back.
#   --name atlas      what the phone calls this server
#   --port 4747       the port it listens on
#   --may "restart nginx.service, start certbot.service, update, reboot"     what it may do to this server, each time after your yes
#   --no-browser      leaves out the place for a browser and its packages. Later: sudo beeko browser
#   --dry-run         only shows what it would do         --yes     does not ask
#   sudo sh server/install.sh --uninstall [--with-data]
set -euf
umask 022
export LC_ALL=C
CODE=/opt/beeko OLD=/opt/.beeko-old DATA=/var/lib/beeko SETTINGS=/etc/beeko.env
UNIT=/etc/systemd/system/beeko.service UPDATE=/etc/systemd/system/beeko-update.service RULES=/etc/polkit-1/rules.d/50-beeko.rules
COMMAND=/usr/local/bin/beeko
case :$PATH: in *:/usr/local/bin:*) ;; *) COMMAND=/usr/bin/beeko;; esac # On some systems sudo does not look into /usr/local/bin.
FROM=$(cd "$(dirname "$0")/.." && pwd -P)
unset URL ADDRESS PORT NAME MAY BROWSER # Not given is something else than given and empty.
YES= DRY= REMOVE= WITH_DATA= AWAY= JOIN=
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }
value() { [ $# -ge 2 ] || stop "$1 needs a value."; case $2 in *[!-A-Za-z0-9._~:/,@\ \[\]]*) stop "$1: this value has a sign that does not belong there.";; esac; }

while [ $# -gt 0 ]; do
  case $1 in
    --url) value "$@"; URL=$2; shift;;
    --address) value "$@"; ADDRESS=$2; shift;;
    --port) value "$@"; PORT=$2; shift;;
    --name) value "$@"; NAME=$2; shift;;
    --may) value "$@"; MAY=$2; shift;;
    --no-browser) BROWSER=no;;
    --join) JOIN=ask # Without the line behind it, it is asked for, so that it does not stay in the history of the shell.
      case ${2-} in http*) case $2 in *[!-A-Za-z0-9._~:/#=\&\[\]]*) stop "--join: this value has a sign that does not belong there.";; *'#join='*) JOIN=$2; shift;; *) stop '--join: that is not the line that your phone shows. It has #join= in it.';; esac;; esac;;
    --yes) YES=1;; --dry-run) DRY=1;; --uninstall) REMOVE=1;; --with-data) WITH_DATA=1;;
    -h|--help) sed -n '2,13p' "$0" | cut -c3-; exit 0;;
    *) stop "I do not know $1. For help: sh server/install.sh --help";;
  esac
  shift
done

agree() { # Shows the plan, and asks once.
  say "$1"; [ -z "$DRY" ] || { say; say 'Nothing was changed.'; exit 0; }
  [ "$(id -u)" = 0 ] || stop 'This needs root. Run it again with sudo in front.'
  [ -z "$YES" ] || return 0
  printf '\nGo on? [y/N] '; { read -r answer < /dev/tty; } 2>/dev/null || stop 'Nobody can answer here. Add --yes when you have read the list.'
  case $answer in y|Y|yes) ;; *) stop 'Nothing was changed.';; esac
}
ours() { grep -q 'Made by server/install.sh' "$1" 2>/dev/null; } # Another package may bring a command of the same name.
home() { getent passwd beeko | cut -d: -f6; }
version() { sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$1/package.json" | head -n 1; }

if [ -n "$REMOVE" ]; then
  { [ -e "$UNIT" ] || [ -e "$CODE" ] || [ -e "$SETTINGS" ] || { [ -n "$WITH_DATA" ] && [ -e "$DATA" ]; }; } || stop 'Beeko is not installed here.'
  PLACE=; [ ! -e /var/lib/beeko-browser ] || PLACE='            /var/lib/beeko-browser with the browser and the sites Beeko is signed in at, its units and the user beeko-browser
  keep      the packages that came for the browser, because something else may use them by now
'
  KEEP=; [ -z "$PLACE" ] || KEEP='
  keep      the packages that came for the browser, because something else may use them by now'
  agree "This removes Beeko:
  stop      beeko.service, and whatever else the user beeko runs
  delete    $CODE, $UNIT, $UPDATE, $RULES, $SETTINGS and the command beeko
$PLACE  $([ -n "$WITH_DATA" ] && echo "delete    $DATA (chats, keys, phones), for good, and the user beeko" || echo "keep      $DATA (chats, keys, phones) and the user beeko. With --with-data they go too")$KEEP"
  systemctl disable --now beeko.service 2>/dev/null || true
  systemctl reset-failed beeko.service 2>/dev/null || true
  sh "$FROM/server/browser.sh" --uninstall --part work || true
  if [ "$(home)" = "$DATA" ]; then
    # Beeko may have asked systemd to keep programs running for its user.
    loginctl disable-linger beeko 2>/dev/null || true
    systemctl stop "user@$(id -u beeko).service" 2>/dev/null || true
    pkill -KILL -u beeko 2>/dev/null || true
    rm -f "/etc/systemd/system/user@$(id -u beeko).service"
    [ -z "$WITH_DATA" ] || userdel beeko 2>/dev/null || userdel -f beeko 2>/dev/null || true
  fi
  rm -rf /opt/beeko /opt/.beeko-old
  rm -f "$UNIT" "$UPDATE" "$RULES" "$SETTINGS"
  for one in /usr/local/bin/beeko /usr/bin/beeko; do if ours "$one"; then rm -f "$one"; fi; done
  [ -z "$WITH_DATA" ] || rm -rf /var/lib/beeko
  systemctl daemon-reload
  say 'Beeko is removed.'; exit 0
fi
[ -z "$WITH_DATA" ] || stop '--with-data only goes with --uninstall.'

# ---- Is everything here? ----
[ -d /run/systemd/system ] || stop 'This system does not run systemd. Use Docker, or start Beeko yourself with npm start.'
case $FROM/ in $CODE/*) stop "Run this from the folder you cloned, not from $CODE.";; esac
for part in hub/src/main.js shared/protocol.js brand.json package.json package-lock.json node_modules/ws/package.json app/dist/index.html; do
  [ -e "$FROM/$part" ] || stop "$part is missing. First run this without sudo, in $FROM: npm ci && npm run build"
done
NODE=${NODE:-$(command -v node || true)}
[ -n "$NODE" ] || stop 'Node.js is missing. Beeko needs 22.18 or newer. If it is there for you but not for root, use: sudo NODE="$(command -v node)" sh server/install.sh'
NODE=$(readlink -f "$NODE" || true)
[ -n "$NODE" ] && [ -x "$NODE" ] || stop 'NODE does not lead to a program.'
case $NODE in
  /home/*|/root/*) stop "Node.js is in $NODE, where the service cannot read it. Install it for the whole system, for example from nodesource.com.";;
  *[!A-Za-z0-9/._+-]*) stop "The path $NODE has a sign that does not belong there.";;
esac
"$NODE" -e 'const [a, b] = process.versions.node.split("."); process.exit(a > 22 || (a == 22 && b >= 18) ? 0 : 1)' || stop "Node.js here is $("$NODE" --version). Beeko needs 22.18 or newer."
[ -z "$(home)" ] || [ "$(home)" = "$DATA" ] || stop 'This server already has a user called beeko who is not from here. Beeko needs that name for itself.'
[ ! -e "$COMMAND" ] || ours "$COMMAND" || stop "$COMMAND is already there, and it is not from here. Remove it first."

[ ! -e "$SETTINGS" ] || [ -r "$SETTINGS" ] || stop "Only root can read $SETTINGS. Run this again with sudo in front."
old() { [ ! -e "$SETTINGS" ] || sed -n "s/^$1=//p" "$SETTINGS" | tail -n 1; } # What was chosen before stays.
if [ -z "${URL+x}${ADDRESS+x}" ]; then URL=$(old BEEKO_URL); ADDRESS=$(old BEEKO_ADDRESS); fi
ARM=$JOIN; [ ! -e "$DATA/.beeko/arm.json" ] || ARM=1 # A machine that belongs to another one opens no port and needs no address and no browser.
[ -z "$ARM" ] || BROWSER=no
NONE='only to look. See --may'; [ -z "$ARM" ] || NONE='none over the services here. See --may' # What else may happen there is said with beeko join.
[ -z "$JOIN" ] || [ -z "${URL-}${ADDRESS-}" ] || stop '--join does not go with --url or --address. This machine calls your server, and nobody has to reach it.'
URL=${URL-}; ADDRESS=${ADDRESS-}; PORT=${PORT-$(old BEEKO_PORT)}; NAME=${NAME-$(old BEEKO_NAME)}; MAY=${MAY-$(old BEEKO_MAY)}
BROWSER=${BROWSER-$(old BEEKO_BROWSER)}
[ ! -e /etc/systemd/system/beeko-browser.socket ] || [ "$BROWSER" != no ] || AWAY=1
OTHERS=$([ ! -e "$SETTINGS" ] || grep -Ev '^BEEKO_(URL|ADDRESS|PORT|NAME|MAY|BROWSER)=' "$SETTINGS" || true)
# Beeko itself looks at the settings. As the person who called sudo, when that works: until here this code belongs to them.
AS=
case ${SUDO_UID:-0}${SUDO_GID:-0} in *[!0-9]*|00) ;; *) AS="setpriv --reuid $SUDO_UID --regid $SUDO_GID --clear-groups"; $AS "$NODE" -e "require('fs').readFileSync(process.argv[1])" "$FROM/hub/src/cli.js" 2>/dev/null || AS=;; esac
FINE=$(cd / && BEEKO_URL=$URL BEEKO_ADDRESS=$ADDRESS BEEKO_PORT=$PORT BEEKO_NAME=$NAME $AS "$NODE" --disable-warning=ExperimentalWarning "$FROM/hub/src/cli.js" check) || exit 1
[ -z "$ARM" ] || FINE='This machine calls your server, so it opens no port here. What may happen on it is decided on this machine, and for every change it asks your phone.'
case $ARM$URL$ADDRESS$FINE in 'The settings are fine.'*) ;; "$FINE") FINE="$FINE
Here you choose with --url https://beeko.example.com or --address 100.101.102.103 behind this command.";; esac

# ---- What Beeko may do to this server ----
RIGHTS= RESTARTS= STARTS= DO_UPDATE= DO_REBOOT= HOW=
IFS=,; for item in $MAY; do
  unset IFS
  item=$(printf %s "$item" | sed 's/^ *//; s/ *$//')
  case $item in
    '') ;; update) DO_UPDATE=1;; reboot) DO_REBOOT=1;;
    'restart '*|'start '*) verb=${item%% *}; unit=${item#* }; case $unit in *[!A-Za-z0-9@._:-]*|''|-*) stop "--may: \"$unit\" is not the name of a service.";; *.*) ;; *) unit=$unit.service;; esac
      case $unit in beeko.*|beeko-update.*|beeko-browser.*|beeko-browser@*) stop "--may: Beeko does not need $unit there.";; esac
      systemctl cat "$unit" >/dev/null 2>&1 || stop "--may: this server has no $unit."
      if [ "$verb" = start ]; then STARTS="$STARTS${STARTS:+, }\"$unit\""; else RESTARTS="$RESTARTS${RESTARTS:+, }\"$unit\""; fi
      RIGHTS="$RIGHTS${RIGHTS:+; }$verb $unit";;
    *) stop "--may knows: restart NAME, start NAME, update, reboot. It does not know \"$item\".";;
  esac
done; unset IFS
if [ -n "$RIGHTS$DO_UPDATE$DO_REBOOT" ]; then
  polkit=$(pkaction --version 2>/dev/null | sed 's/.* //; s/^0\.//; s/[^0-9].*//' || true)
  [ -n "$polkit" ] && [ "$polkit" -ge 106 ] || stop '--may needs polkit 0.106 or newer, which this system does not have (on Debian: apt install polkitd). Without --may Beeko can still look after everything it can read.'
fi
if [ -n "$DO_UPDATE" ]; then
  if command -v apt-get >/dev/null; then HOW='ExecStart=/usr/bin/apt-get update
ExecStart=/usr/bin/apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold upgrade'
  elif command -v dnf >/dev/null; then HOW='ExecStart=/usr/bin/dnf -y upgrade'
  else stop '--may update: I only know apt and dnf.'; fi
fi

[ -z "$DO_UPDATE" ] || RIGHTS="$RIGHTS${RIGHTS:+; }install package updates"
[ -z "$DO_REBOOT" ] || RIGHTS="$RIGHTS${RIGHTS:+; }restart the server"
RIGHTS=${RIGHTS:+"$RIGHTS. Each time after your yes, by $RULES"}

if [ -e "$CODE/package.json" ]; then WHAT="puts Beeko $(version "$FROM") in the place of Beeko $(version "$CODE")"; else WHAT="installs Beeko $(version "$FROM") as a service"; fi
if [ -n "$AWAY" ]; then PLACE="  browser   is taken away, with the sites Beeko is signed in at
"; elif [ -n "$ARM" ]; then PLACE=
elif [ "$BROWSER" = no ]; then PLACE="  browser   left out. Later: sudo beeko browser
"; else PLACE="$(sh "$FROM/server/browser.sh" --part lines)
"; fi
if [ "$JOIN" = ask ] && [ -z "$DRY" ]; then
  printf 'Paste the line that your phone shows under Connections, Add a machine: '; { read -r JOIN < /dev/tty; } 2>/dev/null || stop 'Nobody can answer here. Put the line behind --join, in single quotes.'
fi
agree "This $WHAT:
  user      beeko, without a login and without root rights
  code      $CODE, owned by root, so that nothing Beeko runs can change it
  data      $DATA, only for the user beeko
  settings  $SETTINGS${URL:+
              BEEKO_URL=$URL}${ADDRESS:+
              BEEKO_ADDRESS=$ADDRESS}${PORT:+
              BEEKO_PORT=$PORT}${NAME:+
              BEEKO_NAME=$NAME}
  service   $UNIT, started now and with the server
  command   $COMMAND
$PLACE  rights    ${RIGHTS:-$NONE}${JOIN:+
  joins     the Beeko whose line you gave. It only looks here, until you allow more with: sudo beeko join --may change}

$FINE"

# ---- The work ----
[ -n "$(home)" ] || useradd --system --user-group --home-dir "$DATA" --shell "$(command -v nologin || echo /usr/sbin/nologin)" beeko
# Beeko must not start programs that systemd runs for its user: they would live outside the limits of beeko.service, and after it.
loginctl disable-linger beeko 2>/dev/null || true
systemctl stop "user@$(id -u beeko).service" 2>/dev/null || true
ln -sf /dev/null "/etc/systemd/system/user@$(id -u beeko).service"

# Before Beeko stops, because packages take a while. Beeko does not need a browser to run.
[ -z "$AWAY" ] || sh "$FROM/server/browser.sh" --uninstall --part work || true
[ "$BROWSER" = no ] || NODE=$NODE sh "$FROM/server/browser.sh" --part work || BROWSER=failed

NEW=$(mktemp -d /opt/.beeko-new.XXXXXX)
finish() { # Also when it breaks off in the middle: then the version from before comes back.
  rm -rf "$NEW"
  [ -e "$CODE" ] || [ ! -e "$OLD" ] || { mv "$OLD" "$CODE"; systemctl start beeko.service || true; }
}
trap finish EXIT; trap 'exit 1' INT TERM HUP
mkdir -p "$NEW/hub" "$NEW/app"
cp -RL "$FROM/hub/src" "$FROM/hub/skills" "$FROM/hub/connections" "$FROM/hub/package.json" "$NEW/hub/"
cp -RL "$FROM/shared" "$FROM/server" "$FROM/brand.json" "$FROM/package.json" "$NEW/"
cp -RL "$FROM/app/dist" "$NEW/app/"
"$NODE" "$FROM/server/packages.mjs" "$FROM" "$NEW"
chown -R root:root "$NEW"; chmod -R u+rwX,go+rX,go-w "$NEW"; chmod 755 "$NEW"
if [ -n "$JOIN" ]; then # Before anything that runs is stopped. When the line has run out, everything stays as it was.
  [ -e "$DATA" ] || install -d -o beeko -g beeko -m 700 "$DATA"
  say; printf '%s\n' "$JOIN" | (cd / && BEEKO_HOME=$DATA/.beeko BEEKO_SERVICE=beeko BEEKO_INSTALLS=1 "$NODE" --disable-warning=ExperimentalWarning "$NEW/hub/src/cli.js" join ${NAME:+--name "$NAME"}) || stop 'So nothing was installed. Run this again with a new line.'
fi

umask 077
{
  [ -z "$URL" ] || say "BEEKO_URL=$URL"; [ -z "$ADDRESS" ] || say "BEEKO_ADDRESS=$ADDRESS"; [ -z "$PORT" ] || say "BEEKO_PORT=$PORT"
  [ -z "$NAME" ] || say "BEEKO_NAME=$NAME"; [ -z "$MAY" ] || say "BEEKO_MAY=$MAY"; [ -z "$OTHERS" ] || say "$OTHERS"
  [ "$BROWSER" != no ] || say BEEKO_BROWSER=no
} > "$SETTINGS.new"
mv "$SETTINGS.new" "$SETTINGS"
umask 022

systemctl stop beeko.service 2>/dev/null || true
if [ -e "$CODE" ]; then rm -rf /opt/.beeko-old; mv "$CODE" "$OLD"; fi
mv "$NEW" "$CODE"
sed "s|@NODE@|$NODE|" "$CODE/server/beeko.service" > "$UNIT"
for one in /usr/local/bin/beeko /usr/bin/beeko; do if ours "$one"; then rm -f "$one"; fi; done
printf '#!/bin/sh\n# Made by server/install.sh.\n[ "${1-}" != browser ] || { shift; exec /bin/sh %s/server/browser.sh "$@"; }\nexport BEEKO_HOME=%s/.beeko BEEKO_SERVICE=beeko\nexec %s --disable-warning=ExperimentalWarning %s/hub/src/cli.js "$@"\n' "$CODE" "$DATA" "$NODE" "$CODE" > "$COMMAND"
chmod 755 "$COMMAND"
rm -f "$UPDATE" "$RULES"
[ -z "$DO_UPDATE" ] || printf '# Made by server/install.sh.\n[Unit]\nDescription=Install package updates, started by Beeko after a yes\nAfter=network-online.target\n\n[Service]\nType=oneshot\nEnvironment=DEBIAN_FRONTEND=noninteractive LC_ALL=C.UTF-8\n%s\n' "$HOW" > "$UPDATE"
if [ -n "$RIGHTS$DO_UPDATE$DO_REBOOT" ]; then
  cat > "$RULES" <<RULE
// What the user beeko may do to this server. Made by server/install.sh --may. Everything else still needs root.
polkit.addRule(function (action, subject) {
  if (subject.user !== "beeko") return;
  if (action.id === "org.freedesktop.systemd1.manage-units") {
    var unit = action.lookup("unit"), verb = action.lookup("verb");
    if (verb === "restart" && [$RESTARTS].indexOf(unit) !== -1) return polkit.Result.YES;
    if (verb === "start" && [$STARTS].indexOf(unit) !== -1) return polkit.Result.YES;
    if (${DO_UPDATE:-0} === 1 && verb === "start" && unit === "beeko-update.service") return polkit.Result.YES;
  }
  if (${DO_REBOOT:-0} === 1 && ["org.freedesktop.login1.reboot", "org.freedesktop.login1.reboot-multiple-sessions"].indexOf(action.id) !== -1) return polkit.Result.YES;
});
RULE
  chmod 644 "$RULES"
fi
if command -v restorecon >/dev/null; then restorecon -RF "$CODE" "$COMMAND" "$UNIT" "$SETTINGS" || true; fi # SELinux: files that were moved keep the label of where they came from.
systemctl daemon-reload
systemctl enable beeko.service >/dev/null 2>&1
systemctl reset-failed beeko.service 2>/dev/null || true
systemctl start beeko.service || { say; journalctl -u beeko.service -n 5 --no-pager -o cat; stop "Beeko is installed, but it did not start. The lines above say why.$([ ! -e "$OLD" ] || echo " The version from before is in $OLD.")"; }
rm -rf /opt/.beeko-old
say; "$COMMAND" status || true
[ "$BROWSER" != failed ] || { say; say 'Beeko runs, but this server is not ready for a browser yet. To try it again: sudo beeko browser'; }
[ -z "$ARM" ] || exit 0
case $("$COMMAND" status --json) in *'"at": null'*) ;; *) say; say 'To connect your phone: sudo beeko pair';; esac
