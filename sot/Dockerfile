# The SOT service. Node runs the TypeScript directly (type stripping, Node >= 22.18), so there is no build step.
FROM node:22-alpine

# Type stripping without a flag needs Node 22.18 or later: fail the build on an older base image.
RUN node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a<22||(a===22&&b<18)) process.exit(1)"

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

USER node
EXPOSE 3100
CMD ["node", "src/server.ts"]
