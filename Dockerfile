FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV PORT=3000 DB_FILE=/data/tikrillion.sqlite TRUST_PROXY=1
RUN mkdir -p /data
EXPOSE 3000
CMD ["node", "server.js"]
