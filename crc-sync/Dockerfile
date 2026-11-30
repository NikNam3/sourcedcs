FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# The SOT client (repo sot-client/, a file: dependency at ../sot-client), from
# the named build context `sotclient`, before npm ci links it.
COPY --from=sotclient . /sot-client
RUN npm ci --omit=dev
COPY . .
# Shared reference data (repo refdata/), from the named build context `refdata`
# (docker build --build-context refdata=../refdata). Nothing in src/ reads it any
# more: theaters and airfields come from the SOT (docs/wip/DES-SSOT-P05.md §5.4).
# The copy goes with refdata/ itself (§6 step 5).
COPY --from=refdata . /refdata
# The DCS-gRPC protos (repo dcs-grpc-protos/, shared with the SOT), from the
# named build context `dcsprotos`. src/grpc-client.js resolves
# <service root>/../dcs-grpc-protos, which is /dcs-grpc-protos here.
COPY --from=dcsprotos . /dcs-grpc-protos
# Runtime state lives in state/ — not config/ (shipped squadron data) and not
# data/ (shipped reference tables); see src/state-paths.js. Created and chowned
# BEFORE dropping to `node`: COPY runs as root, so /app is root-owned, and the
# service could not otherwise write its own Board snapshot, audit log or DEM
# cache. In the compose stack this path is a volume; without one it is simply a
# directory inside the container, which is the pre-existing behaviour and is
# what makes a plain `docker run` still work.
RUN mkdir -p /app/state && chown -R node:node /app/state
EXPOSE 3000
USER node
CMD ["node", "server.js"]
