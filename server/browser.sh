#!/bin/sh
# Prepares this server for a browser that Beeko loads itself, after a yes on the phone. It shows what it will do before it does it, and it can run again without harm.
#   sudo beeko browser                    from any folder, when Beeko is installed as a service
#   sudo beeko browser --uninstall        takes the browser away, and the sites Beeko is signed in at
#   sudo sh server/browser.sh --pc FOLDER     where Beeko runs without a service: only the packages, and the right of the browser in FOLDER to build its sandbox
#   --dry-run         only shows what it would do         --yes     does not ask
set -euf
umask 022
export LC_ALL=C
PATH=$PATH:/usr/sbin:/sbin
FROM=$(cd "$(dirname "$0")" && pwd -P)
PLACE=/var/lib/beeko-browser UNITS=/etc/systemd/system SETTINGS=/etc/beeko.env
YES= DRY= REMOVE= PC= PART= # PART: install.sh asks for the lines of its list, or for the work after its own question. The container of the browser asks for the packages.
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }
while [ $# -gt 0 ]; do
  case $1 in
    --yes) YES=1;; --dry-run) DRY=1;; --uninstall) REMOVE=1;;
    --pc) PC=${2-}; case $PC in /*) ;; *) stop '--pc needs a folder that begins with /.';; esac
      case $PC in *[\"\\*?{}^,\[\]]*|*'
'*) stop '--pc: this folder has a sign that does not belong there.';; esac; shift;;
    --part) PART=${2-}; shift;;
    -h|--help) sed -n '2,6p' "$0" | cut -c3-; exit 0;;
    *) stop "I do not know $1. For help: sudo beeko browser --help";;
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
home() { getent passwd "$1" | cut -d: -f6; }
PROFILE=/etc/apparmor.d/beeko-browser${PC:+-pc}
narrow() { [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] && command -v apparmor_parser >/dev/null; }

# ---- Away with it ----
remove() {
  systemctl disable --now beeko-browser.socket 2>/dev/null || true
  systemctl stop 'beeko-browser@*.service' 2>/dev/null || true
  rm -f "$UNITS/beeko-browser.socket" "$UNITS/beeko-browser@.service"
  if [ -e /etc/apparmor.d/beeko-browser ]; then apparmor_parser -R /etc/apparmor.d/beeko-browser 2>/dev/null || true; rm -f /etc/apparmor.d/beeko-browser; fi
  rm -rf /run/beeko-browser
  if [ "$(home beeko-browser)" = "$PLACE/profile" ]; then
    pkill -KILL -u beeko-browser 2>/dev/null || true
    userdel beeko-browser 2>/dev/null || userdel -f beeko-browser 2>/dev/null || true
    groupdel beeko-browser 2>/dev/null || true # It stays when beeko is a member.
  fi
  rm -rf /var/lib/beeko-browser
  systemctl daemon-reload
}
if [ -n "$REMOVE" ]; then
  if [ "$PART" != work ]; then
    [ -e "$PLACE" ] || [ -e "$UNITS/beeko-browser.socket" ] || stop 'The browser is not set up here.'
    agree "This takes the browser away from this server:
  delete    $PLACE with the browser and the sites Beeko is signed in at, for good
            beeko-browser.socket and beeko-browser@.service in $UNITS, and the user beeko-browser
  keep      the packages that came for it, because something else may use them by now. And Beeko itself"
  fi
  remove; [ "$PART" = work ] || say 'The browser is taken away.'; exit 0
fi

# ---- What is missing ----
# The files that the browser asks the system for, each with the package that brings it on Debian and Ubuntu. Fedora and its relatives find a package by the file.
NEEDS='libasound.so.2:libasound2 libatk-1.0.so.0:libatk1.0-0 libatk-bridge-2.0.so.0:libatk-bridge2.0-0 libatspi.so.0:libatspi2.0-0 libdbus-1.so.3:libdbus-1-3 libexpat.so.1:libexpat1
 libgbm.so.1:libgbm1 libgio-2.0.so.0:libglib2.0-0 libglib-2.0.so.0:libglib2.0-0 libgobject-2.0.so.0:libglib2.0-0 libnspr4.so:libnspr4 libnss3.so:libnss3 libnssutil3.so:libnss3 libudev.so.1:libudev1
 libX11.so.6:libx11-6 libxcb.so.1:libxcb1 libXcomposite.so.1:libxcomposite1 libXdamage.so.1:libxdamage1 libXext.so.6:libxext6 libXfixes.so.3:libxfixes3 libxkbcommon.so.0:libxkbcommon0 libXrandr.so.2:libxrandr2'
KNOWN=$(ldconfig -p 2>/dev/null | grep -E 'x86-64|AArch64' || true)
FILES= DEBS=
for one in $NEEDS; do
  case $KNOWN in *"	${one%%:*} ("*) ;; *)
    FILES="$FILES${FILES:+ }${one%%:*}"
    case " $DEBS " in *" ${one#*:} "*) ;; *) DEBS="$DEBS${DEBS:+ }${one#*:}";; esac;;
  esac
done
LETTERS=; [ -n "$(find /usr/share/fonts -name '*.[ot]tf' 2>/dev/null | head -n 1)" ] || LETTERS=1
TRUST=; [ -e /etc/ssl/certs/ca-certificates.crt ] || [ -e /etc/pki/tls/certs/ca-bundle.crt ] || TRUST=1

HOW= NAMES= COUNT= NOT=
case $(uname -m) in x86_64|aarch64|arm64) ;; *) NOT="there is no browser for this kind of processor ($(uname -m))";; esac
apt_names() { # Since 2024 some names end in t64. One question for all of them, because apt reads its whole list each time.
  all="$DEBS${LETTERS:+ fonts-liberation}${TRUST:+ ca-certificates}"
  there=" $(apt-cache policy $all $(say "$all" | sed 's/[^ ]*/&t64/g') 2>/dev/null | awk '/^[^ ]/ { sub(/:$/, ""); name = $0 } /^  Candidate: [^(]/ { print name }' | tr '\n' ' ')"
  for one in $all; do case $there in *" ${one}t64 "*) printf '%s ' "${one}t64";; *" $one "*) printf '%s ' "$one";; esac; done
}
if [ -n "$NOT" ] || [ -z "$FILES$LETTERS$TRUST" ]; then HOW=none
elif command -v apt-get >/dev/null; then HOW=apt
  NAMES=$(apt_names); NAMES=${NAMES% }
  if [ -n "$NAMES" ]; then COUNT=$(apt-get -o Debug::NoLocking=1 --assume-no --no-install-recommends install $NAMES 2>/dev/null || true); else NAMES="$DEBS${LETTERS:+ fonts-liberation}${TRUST:+ ca-certificates}"; fi
elif command -v dnf >/dev/null; then HOW=dnf
  for one in $FILES; do NAMES="$NAMES${NAMES:+ }$one()(64bit)"; done
  NAMES="$NAMES${LETTERS:+ liberation-fonts}${TRUST:+ ca-certificates}"
  COUNT=$(dnf install --assumeno --setopt=install_weak_deps=False $NAMES 2>/dev/null || true)
elif [ -n "$FILES" ]; then NOT="this system lacks $(say "$FILES" | sed 's/ /, /g'), and I only know apt and dnf"
else HOW=none; fi
find_in() { say "$COUNT" | sed -n "$1" | head -n 1; }
# The first form is that of apt until 2.9, the second that of apt 3, the third that of dnf.
MANY=$(find_in 's/.*[^0-9]\([0-9][0-9]*\) newly installed.*/\1/p; s/.*Installing: \([0-9][0-9]*\).*/\1/p; s/^Install  *\([0-9][0-9]*\) Package.*/\1/p')
LOAD=$(find_in 's/^Need to get \([0-9.,]* [kMG]*B\).*/\1/p; s/.*Download size: \([0-9.,]* [kMG]*B\).*/\1/p; s/^Total download size: \([0-9.,]* [kMG]\).*/\1B/p')
DISK=$(find_in 's/^After this operation, \([0-9.,]* [kMG]*B\) of additional.*/\1/p; s/.*Space needed: \([0-9.,]* [kMG]*B\).*/\1/p; s/^Installed size: \([0-9.,]* [kMG]\).*/\1B/p')

# ---- The list ----
if [ -n "$NOT" ]; then
  LINES="  browser   not possible here: $NOT. Beeko itself runs without it"
else
  LATER='so that a browser can be loaded later.'
  if [ "$HOW" = none ]; then LINES="  browser   nothing to download, everything is here $LATER"
  else LINES="  browser   ${MANY:-some} package$([ "${MANY:-0}" = 1 ] || echo s) from this system${LOAD:+, $LOAD to download}${DISK:+, $DISK on disk}, $LATER"; fi
  [ -z "$PART" ] || LINES="$LINES Leave it out with --no-browser"
  [ "$HOW" = none ] || LINES="$LINES
$(say "$NAMES" | sed 's/ /, /g; s/$/, and what these need/' | fold -s -w 100 | sed 's/ *$//; s/^/              /')"
  [ -n "$PC" ] || LINES="$LINES
              $UNITS/beeko-browser.socket and beeko-browser@.service, the user beeko-browser without a login, and $PLACE"
  ! narrow || LINES="$LINES
              $PROFILE, so that this browser may build its sandbox"
fi
[ "$PART" != lines ] || { say "$LINES"; exit 0; }

if [ -z "$PART" ]; then
  [ -n "$PC" ] || [ "$(home beeko)" = /var/lib/beeko ] || stop 'Beeko is not installed here as a service. First, in the folder you cloned: sudo sh server/install.sh'
  [ -n "$PC" ] || [ -e /opt/beeko/server/browser/start.sh ] || stop 'This Beeko is from before it knew a browser. Update it first: sudo sh server/install.sh'
  NEWS=
  PID=$(systemctl show -p MainPID --value beeko.service 2>/dev/null || true)
  AGAIN=; [ -n "$PC" ] || [ "${PID:-0}" = 0 ] || AGAIN=1
  if [ -n "$AGAIN" ]; then # A running program does not learn that its user has a new group.
    GROUP=$(getent group beeko-browser | cut -d: -f3 || true)
    [ -z "$GROUP" ] || case " $(sed -n 's/^Groups:[[:space:]]*//p' "/proc/$PID/status" 2>/dev/null) " in *" $GROUP "*) AGAIN=;; esac
  fi
  [ -z "$AGAIN" ] || NEWS="
  restart   beeko.service, once, because Beeko becomes a member of the group beeko-browser"
  [ -z "$NOT" ] || { say "$LINES"; exit 1; }
  agree "This prepares $([ -n "$PC" ] && echo 'this PC' || echo 'this server') for the browser of Beeko:
$LINES$NEWS"
fi
[ -z "$NOT" ] || exit 1

# ---- The work ----
if [ "$HOW" != none ]; then
  say; say 'Installing the packages for the browser. This can take some minutes.'
  # needrestart would ask, or restart services that have nothing to do with this.
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
  if [ "$HOW" = apt ]; then
    apt-get -qq update >/dev/null || true
    NAMES=$(apt_names)
    # Right after the first start of a server its own updates often hold the lock.
    [ -n "$NAMES" ] && apt-get -qq -y -o DPkg::Lock::Timeout=600 --no-install-recommends install $NAMES >/dev/null || stop 'The packages for the browser could not be installed. The lines above say why.'
  else dnf -q -y --setopt=install_weak_deps=False install $NAMES >/dev/null || stop 'The packages for the browser could not be installed. The lines above say why.'; fi
fi
if narrow; then
  printf 'abi <abi/4.0>,\ninclude <tunables/global>\n# The browser of Beeko builds a sandbox of its own. Ubuntu allows that only to programs with a name here. Made by server/browser.sh.\nprofile beeko-browser%s "%s/program/*/chrome-headless-shell" flags=(unconfined) {\n  userns,\n  include if exists <local/beeko-browser>\n}\n' "${PC:+-pc}" "${PC:-$PLACE}" > "$PROFILE"
  apparmor_parser -r "$PROFILE" || stop "$PROFILE could not be loaded, so the browser cannot build its sandbox."
fi
[ "$PART" != packages ] || exit 0
[ -z "$PC" ] || { say 'This PC is ready for the browser.'; exit 0; }

[ -z "$(home beeko-browser)" ] || [ "$(home beeko-browser)" = "$PLACE/profile" ] || stop 'This server already has a user called beeko-browser who is not from here.'
[ -n "$(home beeko-browser)" ] || useradd --system --user-group --home-dir "$PLACE/profile" --shell "$(command -v nologin || echo /usr/sbin/nologin)" beeko-browser
usermod -aG beeko-browser beeko
install -d -m 755 "$PLACE"
install -d -o beeko -g beeko -m 755 "$PLACE/program"
install -d -o beeko-browser -g beeko-browser -m 700 "$PLACE/profile"
install -d -o beeko -g beeko-browser -m 2770 "$PLACE/files"
NODE=${NODE:-$(sed -n 's/^ExecStart=\([^ ]*\) .*/\1/p' "$UNITS/beeko.service")}
sed "s|@NODE@|$NODE|" "$FROM/beeko-browser@.service" > "$UNITS/beeko-browser@.service"
cp "$FROM/beeko-browser.socket" "$UNITS/beeko-browser.socket"
if command -v restorecon >/dev/null; then restorecon -RF "$PLACE" "$UNITS/beeko-browser.socket" "$UNITS/beeko-browser@.service" || true; fi
systemctl daemon-reload
systemctl enable beeko-browser.socket >/dev/null 2>&1
systemctl restart beeko-browser.socket || stop 'beeko-browser.socket did not start. This shows why: sudo journalctl -n 20 -u beeko-browser.socket'
[ -z "$PART" ] || exit 0

if grep -q '^BEEKO_BROWSER=' "$SETTINGS" 2>/dev/null; then sed -i '/^BEEKO_BROWSER=/d' "$SETTINGS"; fi # It was left out with --no-browser before.
[ -z "$AGAIN" ] || systemctl restart beeko.service || stop 'beeko.service did not start again. This shows why: sudo journalctl -n 20 -u beeko.service'
if [ -e "$PLACE/program/now/chrome-headless-shell" ]; then
  LOST=$(ldd "$PLACE/program/now/chrome-headless-shell" 2>/dev/null | sed -n 's/^[[:space:]]*\([^ ]*\) => not found.*/\1/p' | sort -u | tr '\n' ' ')
  [ -z "$LOST" ] || stop "This server is ready, but the browser still misses: $LOST"
  say 'This server is ready, and the browser is loaded.'
else say 'This server is ready. Now load the browser from your phone: Connections, then Browser, then "Install it".'; fi
