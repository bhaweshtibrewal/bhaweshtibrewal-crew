# The AI Crew MCP server in a container. It speaks MCP over stdio, so run it with -i:
#   docker build -t bhaweshtibrewal-crew . && docker run -i --rm -v bhaweshtibrewal-crew:/data bhaweshtibrewal-crew
# /data holds the cache of checked files and the local usage log.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY scripts/chmod-bin.mjs scripts/
COPY src src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production CREW_HOME=/data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY catalog catalog
COPY LICENSE NOTICE README.md ./
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
ENTRYPOINT ["node", "/app/dist/cli.js"]
