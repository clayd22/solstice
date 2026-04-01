FROM node:20-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends poppler-utils netcat-openbsd \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable

WORKDIR /app

COPY backend/package.json backend/pnpm-lock.yaml /app/backend/
COPY frontend/package.json frontend/pnpm-lock.yaml /app/frontend/

RUN cd /app/backend && pnpm install --frozen-lockfile
RUN cd /app/frontend && pnpm install --frozen-lockfile

COPY . /app

# Build both apps before runtime.
RUN cd /app/backend && pnpm exec prisma generate && pnpm build
RUN cd /app/frontend && pnpm build

COPY docker/start.sh /app/docker/start.sh
RUN chmod +x /app/docker/start.sh

EXPOSE 3000 3001

CMD ["/app/docker/start.sh"]
