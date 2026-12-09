# The Chat Service (ADR-0003), mirroring src/features/food/api/Dockerfile. Build context: the feature
# root (src/features/chatbot); its .dockerignore admits only what is copied here, so no .env file,
# test fixture, eval data or UI code can reach the image.
#   docker build -f server/Dockerfile -t aparajeyo-chatbot .
# The Bun version must equal "packageManager" in the repository's root package.json.
FROM oven/bun:1.4.4
WORKDIR /app

# contract/ resolves its packages (zod) from the feature root, the server from server/.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY server/package.json server/bun.lock server/
RUN cd server && bun install --frozen-lockfile --production

COPY contract contract
COPY server server

# Production refuses to boot without the upstream URLs, CORS origins, stores and salt, and refuses
# the local-replay fixtures (server.ts). Render sets PORT; 8003 is the local default.
ENV NODE_ENV=production
USER bun
WORKDIR /app/server
EXPOSE 8003
CMD ["bun", "server.ts"]
