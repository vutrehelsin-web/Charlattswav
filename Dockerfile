FROM node:22-slim AS base

WORKDIR /app

COPY package.json package-lock.json* ./
RUN NODE_ENV=development npm install --include=dev --include=optional --legacy-peer-deps --no-audit --no-fund

COPY . .
RUN NODE_ENV=production NODE_OPTIONS="--max-old-space-size=1536" npm run build

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.ts"]
