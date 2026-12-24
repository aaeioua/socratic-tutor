# PROTOTYPE, throwaway
FROM node:26-slim
ARG WITH_CLAUDE=1
WORKDIR /app
RUN mkdir -p /state /claude /keys && chown node:node /app /state /claude && apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates git >/dev/null && rm -rf /var/lib/apt/lists/*
USER node
COPY --chown=node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && rm -rf /home/node/.npm node_modules/@anthropic-ai/*-musl node_modules/@next/*-musl node_modules/@llamaindex/*-musl node_modules/@img && if [ "$WITH_CLAUDE" != 1 ]; then rm -rf node_modules/@anthropic-ai; fi
COPY --chown=node . .
ARG APP_VERSION=1
ENV APP_VERSION=$APP_VERSION NEXT_TELEMETRY_DISABLED=1 CLAUDE_CONFIG_DIR=/claude PATH=/app/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN npx next build
EXPOSE 3000
CMD ["node", "start.mjs"]
