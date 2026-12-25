# KL 断线：给 Claude Code 的项目包

**网站**：https://linebreak-kl-579619937477.asia-southeast1.run.app （90 秒故事：https://linebreak-kl-579619937477.asia-southeast1.run.app/#talk ）。怎么更新看 `docs/DEPLOY.md`。

## 怎么开始

1. 解压这个文件夹。
2. 在文件夹里打开终端，输入 `claude`。
3. 打开 `PROMPT.md`，把第一段贴进去。

电脑要先有 Node.js 和 Python。

## 看画面

```
npm install
npm run dev
```

打开 http://localhost:5173 。没有网络也看得到，只是少了街道和建筑。

一打开就可以点地图上任何一段轨道（“Cut a segment”）。想看真实的断线，在左上角选日期。也可以直接打开，例如 http://localhost:5173/#2026-12-08 或 http://localhost:5173/#pick/KJ14-KJ15 。

上面那排最后的太阳／月亮按钮可以切换白天和夜晚。打开时是夜晚，选过就记在那台电脑的浏览器里。演讲影片用夜晚。

## 演讲

- 90 秒故事：http://localhost:5173/#talk 。空白键开始和暂停，左右键跳一段，Esc 离开。
- 演讲稿和会被问到的问题：`docs/TALK.md`。给同学试看：`docs/TRY.md`。

```
npm run offline    # 做出 offline/LineBreak-KL.html，双击就能开，不用网络
npm run record     # 用离线版录成 offline/LineBreak-KL-90s.mp4，约 1 分钟
```

`offline/` 很大，不会上传。改了画面要重做这两个。

## 让 AI 读口语和公告（可以不用）

把 `.env.example` 复制成 `.env`，填上自己的 ILMU API key（console.ilmu.ai），重开 `npm run dev`。没有 key 也能用，同一张表自己填。

```
npm run exam practice        # 练习题，AI 和规则同场
npm run exam freeze speech   # 冻结提示词
npm run exam blind speech    # 盲测，只能考一次
```

公告盲测要先由两个人填好 `exam/unseen_answers.csv`，原文存成 `exam/texts/<编号>.txt`。

## 跑测试

```
npm install
npm test
npm run e2e    # 用 Edge 打开画面检查
```

Windows 的 PowerShell 如果说不能运行脚本，把 `npm` 换成 `npm.cmd`。

## 里面有什么

| 文件 | 内容 |
|---|---|
| `PROMPT.md` | 要贴的提示词 |
| `CLAUDE.md` | Claude Code 每次都会读的规则 |
| `docs/PLAN.md` | 计划书 |
| `docs/FINDINGS.md` | 已证实的数字，和不能说的话 |
| `data/` | 车站、路线、乘客、4 场断线、假设 |
| `src/engine/` | 正式版的计算：转线、派车、积压、缺车范围 |
| `src/story/` | 四场断线怎么讲：章节、公告、每一刻的数字 |
| `src/ui/` | 派车面板和时间轴。画面全部是英文；`data/` 里的中文摘要在 `src/story/english.ts` 翻译 |
| `src/scene/` | 3D 地图、断口、人柱 |
| `src/data/` | 读取资料 |
| `src/reading/` | 口语和公告的表，确认后才变成数字 |
| `server/` | 本机服务：请 AI 填表。key 只在这里用 |
| `scripts/` | 考 AI、做离线版、录像的工具 |
| `tests/` | 正式版的测试，核对标准答案 |
| `reference/` | 参考计算和 26 个测试 |
| `exam/` | 考 AI 用的题目和答案 |

## 数据来源

- 乘客量：data.gov.my，Rapid Rail 每日站到站，2026 年 1 月 1 日至 12 月 23 日
- 路网和班次：data.gov.my GTFS，2026 年 12 月 4 日下载，CC BY 4.0
- 每小时比例：data.gov.my，KTM Komuter 2025，CC BY 4.0
- 断线资料：Rapid KL 公告和新闻，链接在 `data/incidents.json`

展示时要写明这些来源。这是学生项目，跟 Rapid KL 和 Prasarana 没有关系。
