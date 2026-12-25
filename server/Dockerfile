# Keep Playwright image tag aligned with `dependencies.playwright` in server/package.json
FROM mcr.microsoft.com/playwright:v1.66.1-noble

ENV NODE_ENV=production \
    PORT=5000 \
    SCREENSHOT_DIR=/app/screenshots \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

# Install production dependencies only
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi \
  && npm cache clean --force

# Copy server source code
COPY src ./src

# Prepare writable screenshot storage and run as non-root pwuser (included in Playwright base image)
RUN mkdir -p /app/screenshots \
  && chown -R pwuser:pwuser /app /ms-playwright

USER pwuser

EXPOSE 5000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:5000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
