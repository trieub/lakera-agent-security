ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app
# Cài theo lockfile để build tái lập được và tận dụng cache layer khi chỉ đổi mã nguồn.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
# Typecheck, bundle, and write the Brotli/gzip copies the edge server sends as they are.
RUN npm run build

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production PORT=8080
# Same Node.js base image as every other application service: no additional third-party runtime image required.
COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node server.mjs ./server.mjs
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
