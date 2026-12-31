#!/bin/sh
# Runs inside beeko-browser@.service, or in the container of the browser. The line to Beeko is standard input: one socket for both directions.
# There is no --no-sandbox here, and there never may be: without its sandbox one bad page has the whole program.
D=/var/lib/beeko-browser P=/var/lib/beeko-browser/program/now/chrome-headless-shell
# No browser: it was taken away, so what the sites left in it goes too.
[ -x "$P" ] || { find "$D/profile" -mindepth 1 -delete; echo 'No browser is loaded.' >&2; exit 0; }
"$1" /opt/beeko/server/browser/relay.js 3128 /run/beeko-browser/guard.sock /tmp/relay < /dev/null &
i=0; while [ ! -e /tmp/relay ] && [ $i -lt 200 ]; do i=$((i+1)); sleep 0.05; done
# Each site in a program of its own, so that one that breaks into its program finds the sign-ins of no other. It costs about 11 MB for each frame of another site.
APART=; while read -r name kb _; do [ "$name" != MemAvailable: ] || [ "$kb" -lt 1536000 ] || APART=--site-per-process; done < /proc/meminfo
# The same flags as FLAGS in hub/src/browser/browser.js, which is for a PC without this service.
exec "$P" --remote-debugging-pipe --user-data-dir="$D/profile" --proxy-server=http://127.0.0.1:3128 '--proxy-bypass-list=<-loopback>' $APART \
  --webrtc-ip-handling-policy=disable_non_proxied_udp --disable-background-networking --disable-component-update --disable-sync --disable-extensions --disable-default-apps \
  --disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,InterestFeedContentSuggestions,Reporting,NetworkErrorLogging,Prerender2 \
  --no-first-run --no-default-browser-check --no-pings --mute-audio --hide-scrollbars --force-device-scale-factor=2 --disable-gpu --password-store=basic --disk-cache-size=20000000 --window-size=1280,900 about:blank 3<&0 4>&0
