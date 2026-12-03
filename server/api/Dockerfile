FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# argon2 is a native Node addon; these tools allow a source build if a prebuilt
# binary is unavailable for the target Yandex Cloud architecture.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --omit=dev

COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts

USER node
EXPOSE 8080
CMD ["npm", "start"]
