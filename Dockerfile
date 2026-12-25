# Build the page first, then keep only what is needed to run it
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/zod ./node_modules/zod
COPY server ./server
COPY src/reading ./src/reading
# Blind test results: the AI is used only if it beat the rules
COPY exam/results ./exam/results
USER node
EXPOSE 8080
CMD ["node", "server/main.ts"]
