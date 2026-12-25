FROM node:24-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
COPY package*.json prisma7.config.ts ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run prisma:generate && npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    TZ=Africa/Luanda \
    PORT=3000
# ffmpeg/ffprobe para o futuro worker media-transcode
RUN apk add --no-cache ffmpeg
COPY --from=builder /app/package*.json ./
# O cliente Prisma gerado é copiado do builder; sem devDependencies nem postinstall.
RUN npm ci --omit=dev --ignore-scripts
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/src/generated ./src/generated
COPY --from=builder /app/prisma ./prisma
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
