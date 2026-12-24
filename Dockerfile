FROM docker.io/library/node:26.15.1-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx next build && rm -rf .next/cache && npm prune --omit=dev --no-audit --no-fund
# Builds for another kind of Linux, 300 MB of them Claude Code.
RUN rm -rf node_modules/@*/*-musl

FROM docker.io/library/node:26.15.1-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app ./
RUN ln -s /app/server/claude-login.sh /usr/local/bin/claude-login && chmod +x server/claude-login.sh
EXPOSE 3000
CMD ["sh", "server/enter.sh"]
