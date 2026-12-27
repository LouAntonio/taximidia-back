FROM node:24-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY package*.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run prisma:generate && npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    TZ=Africa/Luanda \
    PORT=3000
# ffmpeg/ffprobe para o worker media-transcode; curl para o HEALTHCHECK /ready
RUN apk add --no-cache ffmpeg curl
COPY --from=builder /app/package*.json ./
# O cliente Prisma gerado é copiado do builder; sem devDependencies nem postinstall.
RUN npm ci --omit=dev --ignore-scripts
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
# Motores Prisma (musl) para o `prisma migrate deploy` one-off do deploy blue/green:
# o `npm ci --ignore-scripts` acima não os descarrega. Generate não liga à BD.
RUN DATABASE_URL=postgresql://taximidia:taximidia@localhost:5432/taximidia \
    ./node_modules/.bin/prisma generate
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 --start-period=20s \
    CMD curl -fsS http://localhost:3000/ready || exit 1
CMD ["node", "dist/main.js"]
