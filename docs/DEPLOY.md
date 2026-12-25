# 部署到 Google Cloud Run

网址：https://linebreak-kl-579619937477.asia-southeast1.run.app

放在 Google Cloud 项目 `linebreak-kl`，新加坡（`asia-southeast1`）。跟 SemakBelian 分开，互不影响。

一个 Docker 服务同时放网页和 AI 接口（`server/main.ts`）。没有数据库。

## 第一次

要有 Google Cloud 项目，而且开了计费。新项目要先让打包账号读得到上传的程序（只做一次，已经做了）：

```
gcloud projects add-iam-policy-binding linebreak-kl --member=serviceAccount:579619937477-compute@developer.gserviceaccount.com --role=roles/run.builder
```

然后部署：

```
gcloud run deploy linebreak-kl --source . --project linebreak-kl --region asia-southeast1 --allow-unauthenticated --max-instances 1 --memory 512Mi
```

更新网站也是部署那一行。推上 GitHub 不会自动更新网站。

- `--max-instances 1`：AI 的次数上限记在内存里，只开一台才算得准，也不会突然多花钱。
- 没人看的时候会自动关掉，下一个人打开要多等几秒。演讲前先打开一次。

## AI（可以不用）

在 Cloud Run 的服务页按 **Edit & deploy new revision** → **Variables & Secrets**，加 `ILMU_API_KEY`。key 只填在那里，不要写进代码，也不要贴在聊天里。最好为网站另外开一个 key，要停用时不影响自己电脑。

- 没有填时，网页会显示“现在没有 AI”，同一张表可以自己填。
- 网址是公开的，谁都能按，所以有上限：同一个网络一小时 30 次，全部人 24 小时 200 次（`server/main.ts`）。服务重开后会从头算。

## 部署之后检查

- `/api/health` 回 `{"ok":true}`
- 四场重播、自己点断、`/#talk` 都打得开
- `/api/ai` 看 AI 有没有开
