FROM docker.io/library/node:26.15.1-slim AS build
# In both stages, so that the scripts that remove old builds find all of them.
LABEL app=socratic-tutor
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# What pdf.js fetches while it draws a page. The page policy allows only the app's own.
RUN mkdir -p public/pdfjs && cd node_modules/pdfjs-dist && \
  cp -r legacy/build/pdf.worker.min.mjs cmaps standard_fonts wasm /app/public/pdfjs/ && \
  cp /app/src/lib/pdf-worker.mjs /app/public/pdfjs/
# English for reading scans. The package is only for getting it.
RUN mkdir languages && \
  gunzip -c node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz > languages/eng.traineddata
RUN npx next build && rm -rf .next/cache && npm prune --omit=dev --no-audit --no-fund
# Only a private build has Claude Code, which may not be passed on. compose.override.yaml asks for it.
ARG CLAUDE_CODE=no
RUN [ "$CLAUDE_CODE" = yes ] || { \
  npm uninstall @anthropic-ai/claude-agent-sdk --omit=dev --ignore-scripts --no-audit --no-fund && \
  rm -r node_modules/@anthropic-ai server/claude-login.sh; }
# Builds for another kind of Linux, 300 MB of them Claude Code, and the canvas that
# pdf.js uses outside a browser. Last, because npm puts back what is missing.
# Also what Next.js only needs for building, and for changing and drawing pictures, which the app
# doesn't do. Most of that is under licences that ask for source code. scripts/notices.ts skips what goes here.
RUN rm -rf node_modules/@*/*-musl node_modules/@napi-rs node_modules/@tesseract.js-data \
  node_modules/@next/swc-* node_modules/@next/safe-image-optimization* node_modules/@img node_modules/sharp \
  node_modules/next/dist/compiled/@vercel/og
# After everything that adds or removes a package. Fails if one may not be passed on.
RUN CLAUDE_CODE="$CLAUDE_CODE" node notices/collect.ts && rm -r notices

FROM docker.io/library/node:26.15.1-slim
LABEL app=socratic-tutor \
  org.opencontainers.image.source=https://github.com/aaeioua/socratic-tutor \
  org.opencontainers.image.licenses=MIT
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app ./
RUN chmod +x server/load-sample.ts && ln -s /app/server/load-sample.ts /usr/local/bin/load-sample && \
  if [ -e server/claude-login.sh ]; then \
    chmod +x server/claude-login.sh && ln -s /app/server/claude-login.sh /usr/local/bin/claude-login; \
  fi
EXPOSE 3000
CMD ["sh", "server/enter.sh"]
