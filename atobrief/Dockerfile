# ─── Build stage ──────────────────────────────────────────
FROM node:22-alpine AS deps

WORKDIR /app
COPY package.json package-lock.json ./
# The SOT client (repo sot-client/, a file: dependency at ../sot-client), from
# the named build context `sotclient`, before npm ci links it.
COPY --from=sotclient . /sot-client
RUN npm ci --omit=dev

# ─── Runtime stage ────────────────────────────────────────
FROM node:22-alpine

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
# node_modules/sot-client is a link to /sot-client, so the runtime stage needs it too.
COPY --from=sotclient . /sot-client

# Whole (filtered) context rather than a per-file list -- an explicit list
# silently drops any new top-level file from the image if someone forgets
# to add it here, exactly like sourcedcs-web's Dockerfile once did
# (shipped without releases.js, crashed every container on boot).
COPY . .

# No refdata/: SAM systems and weapon short codes come from the SOT
# (reference-route.js, docs/wip/DES-SSOT-P05.md section 5.4).

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

USER node

CMD ["node", "server.js"]
