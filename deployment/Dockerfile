# syntax=docker/dockerfile:1

FROM oven/bun:1.5.0 AS build
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
ENV NODE_ENV=production
ENV BUILD_ENV=production
RUN bun run build

FROM oven/bun:1.5.0 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.5.0-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV BUILD_ENV=production

COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=build --chown=bun:bun /app/dist ./dist
COPY --from=build --chown=bun:bun /app/public ./public
COPY --from=build --chown=bun:bun /app/.drizzle ./.drizzle
COPY --from=build --chown=bun:bun /app/package.json ./

USER bun
EXPOSE 3000
ENTRYPOINT ["bun"]
CMD ["dist/serve.js"]
