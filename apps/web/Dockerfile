FROM oven/bun:1.4 AS build
WORKDIR /app
COPY . .
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile
ARG PUBLIC_SERVER_URL
ARG ORIGIN=http://localhost:3001
ENV PUBLIC_SERVER_URL=${PUBLIC_SERVER_URL} ORIGIN=${ORIGIN} NODE_ENV=production
RUN cd apps/web && bun run build

FROM oven/bun:1.4-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001
COPY --from=build /app /app
WORKDIR /app/apps/web
USER bun
EXPOSE 3001
CMD ["bun", "build/index.js"]
