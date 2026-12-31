# Beeko in a container. It only sees and controls what the container can see. To look after the whole server, use server/install.sh.
# Do not hand it the socket of Docker: whoever has that is root on the server.
# The browser is a container of its own, see server/browser/Dockerfile and compose.yaml, so server/browser.sh has no work here. What the two share is made here too, because the container that starts first decides whom it belongs to.
FROM node:24-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY hub/package.json hub/
COPY app/package.json app/
RUN npm ci
COPY . .
RUN npm run build && node server/packages.mjs . /packages

FROM node:24-slim
WORKDIR /opt/beeko
COPY --from=build /src/package.json /src/brand.json ./
COPY --from=build /src/shared shared
COPY --from=build /src/hub/package.json hub/
COPY --from=build /src/hub/src hub/src
COPY --from=build /src/hub/skills hub/skills
COPY --from=build /src/hub/connections hub/connections
COPY --from=build /src/app/dist app/dist
COPY --from=build /packages/node_modules node_modules
RUN printf '#!/bin/sh\nexec node --disable-warning=ExperimentalWarning /opt/beeko/hub/src/cli.js "$@"\n' > /usr/local/bin/beeko && chmod 755 /usr/local/bin/beeko \
  && mkdir /data && chown node:node /data && chmod 700 /data \
  && groupadd --gid 4748 beeko-browser && usermod -aG beeko-browser node \
  && install -d -o node -g node -m 755 /var/lib/beeko-browser/program && install -d -o node -g beeko-browser -m 2770 /var/lib/beeko-browser/files /run/beeko-browser
ENV NODE_ENV=production HOME=/data BEEKO_HOME=/data/.beeko BEEKO_CONTAINER=1 BEEKO_LISTEN=all
USER node
VOLUME /data
EXPOSE 4747
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s CMD ["beeko", "status", "--quiet"]
CMD ["beeko", "start"]
