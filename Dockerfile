# syntax=docker/dockerfile:1
ARG NODE_IMAGE=192.168.167.4/dockerhub-proxy/library/node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    LOG_FORMAT=json \
    ARTIFACT_DIR=/var/lib/sculta-connector/artifacts

WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
RUN mkdir -p /var/lib/sculta-connector/artifacts && chown -R node:node /var/lib/sculta-connector

USER node
EXPOSE 8443
CMD ["node", "dist/main.js"]
