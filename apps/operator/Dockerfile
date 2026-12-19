# Build context: the repository root (Railway root directory "/", config apps/operator/railway.json).
FROM node:22-alpine AS prune
WORKDIR /repo
ENV TURBO_TELEMETRY_DISABLED=1
RUN npm install -g turbo@2.11.17
COPY . .
# Only @babylog/operator and the workspace packages it depends on, with a matching lockfile.
RUN turbo prune @babylog/operator --docker

FROM node:22-alpine AS build
WORKDIR /repo
ENV TURBO_TELEMETRY_DISABLED=1
COPY --from=prune /repo/out/json/ ./
RUN npm ci --ignore-scripts
COPY --from=prune /repo/out/full/ ./
RUN npx turbo run build --filter=@babylog/operator && npm prune --omit=dev --ignore-scripts

FROM node:22-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo/package.json ./
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
# The app's own folder too: dist, and node_modules npm could not hoist.
COPY --from=build /repo/apps/operator ./apps/operator
WORKDIR /repo/apps/operator
USER node
EXPOSE 3001
CMD ["node", "dist/index.js"]
