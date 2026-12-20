FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN DATABASE_URL=postgresql://placeholder:placeholder@localhost:5432/messhall npx prisma generate
COPY --chown=node:node . .
USER node
ENV NODE_ENV=production
EXPOSE 3001
CMD ["node", "index.js"]
