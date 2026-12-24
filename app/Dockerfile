# PROTOTYPE, throwaway
FROM node:26-slim
ARG WITH_CLAUDE=0
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error && rm -rf /root/.npm node_modules/@anthropic-ai/*-musl node_modules/@next/*-musl node_modules/@llamaindex/*-musl node_modules/@img && if [ "$WITH_CLAUDE" != 1 ]; then rm -rf node_modules/@anthropic-ai; fi
COPY . .
ARG APP_VERSION=1
ENV APP_VERSION=$APP_VERSION NEXT_TELEMETRY_DISABLED=1 DISABLE_TELEMETRY=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 CLAUDE_CONFIG_DIR=/claude
RUN npx next build && chmod -R a+rX /app && chmod -R a+w /app/convex /app/.next && ln -s /app/node_modules/@anthropic-ai/claude-agent-sdk-linux-$(node -p process.arch)/claude /usr/local/bin/claude
RUN ln -s /app/claude-login.sh /usr/local/bin/claude-login && chmod 755 /app/claude-login.sh
EXPOSE 3000
CMD ["sh", "enter.sh"]
