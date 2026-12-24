FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force && mkdir /data && chown node:node /data
COPY server.ts join.html ./
USER node
ENV HOST=0.0.0.0 PORT=47810 DATA_DIR=/data NODE_ENV=production NODE_NO_WARNINGS=1
VOLUME /data
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:47810/health || exit 1
CMD ["node", "server.ts"]
