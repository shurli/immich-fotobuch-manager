FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs book-store.mjs ./
COPY public ./public
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=production PORT=3004 FOTOBOOK_DATA_DIR=/app/data
VOLUME ["/app/data"]
EXPOSE 3004
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
 CMD wget -q -O - http://127.0.0.1:${PORT:-3004}/healthz >/dev/null 2>&1 || exit 1
USER node
CMD ["node", "server.mjs"]
