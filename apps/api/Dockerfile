FROM node:20-slim AS base
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Root workspace files
COPY package.json package-lock.json turbo.json ./

# Shared packages
COPY packages/ packages/

# API app
COPY apps/api/ apps/api/

RUN npm install

# Generate Prisma client (needs a dummy DATABASE_URL at build time)
RUN cd apps/api && DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy" npx prisma generate

RUN npx turbo run build --filter=api

EXPOSE 3003

# The deploy gateway waits for healthy before it calls a release done.
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3003)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

WORKDIR /app/apps/api

# "compiled" makes @cadry/types resolve to its built JS (dev tools read its .ts sources)
CMD ["sh", "-c", "npx prisma migrate deploy && node --conditions=compiled dist/index.js"]
