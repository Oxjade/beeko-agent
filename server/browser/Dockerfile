# The place where the browser of Beeko runs: its packages, a user of its own, and nothing of Beeko but two small scripts.
# The browser itself is not in here. Beeko loads it from Google after a yes on the phone, into a folder that this container can only read.
FROM node:24-slim
COPY server/browser.sh /tmp/browser.sh
RUN sh /tmp/browser.sh --yes --part packages && rm -rf /tmp/browser.sh /var/lib/apt/lists/*
# The same numbers as in server/Dockerfile: they are what the two containers share.
RUN groupadd --gid 4748 beeko-browser && useradd --uid 4748 --gid 4748 --no-create-home --home-dir /var/lib/beeko-browser/profile --shell /usr/sbin/nologin beeko-browser \
  && install -d -o node -g node -m 755 /var/lib/beeko-browser/program && install -d -o node -g beeko-browser -m 2770 /var/lib/beeko-browser/files /run/beeko-browser \
  && install -d -o beeko-browser -g beeko-browser -m 700 /var/lib/beeko-browser/profile
COPY server/browser/package.json server/browser/listen.js server/browser/relay.js server/browser/start.sh /opt/beeko/server/browser/
ENV NODE_ENV=production HOME=/var/lib/beeko-browser/profile LANG=C.UTF-8
USER beeko-browser
CMD ["node", "/opt/beeko/server/browser/listen.js", "/run/beeko-browser/browser.sock", "/opt/beeko/server/browser/start.sh", "/tmp"]
