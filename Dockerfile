# 先打包网页，再只留下跑得起来要用的东西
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
# 盲测成绩：考赢规则才会用 AI
COPY exam/results ./exam/results
USER node
EXPOSE 8080
CMD ["node", "server/main.ts"]
