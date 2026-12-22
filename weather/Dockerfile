# The weather service. Node runs the TypeScript directly (type stripping, Node >= 22.18), so there is no build step.
FROM node:22-alpine

# Type stripping without a flag needs Node 22.18 or later: fail the build on an older base image.
RUN node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a<22||(a===22&&b<18)) process.exit(1)"

WORKDIR /app

COPY package*.json ./
# The SOT client (repo sot-client/, a file: dependency at ../sot-client), from the named build context `sotclient`,
# before npm ci links it.
COPY --from=sotclient . /sot-client
RUN npm ci --omit=dev

COPY . .

USER node
CMD ["node", "src/server.ts"]
