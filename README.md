# KL 断线：给 Claude Code 的项目包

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

左上角选哪一场断线，或选“自己点断”，点地图上任何一段轨道。也可以直接打开，例如 http://localhost:5173/#2026-12-08 或 http://localhost:5173/#pick/KJ14-KJ15 。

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
| `src/ui/` | 派车面板和时间轴 |
| `src/scene/` | 3D 地图、断口、人柱 |
| `src/data/` | 读取资料 |
| `tests/` | 正式版的测试，核对标准答案 |
| `reference/` | 参考计算和 21 个测试 |
| `exam/` | 考 AI 用的题目和答案 |

## 数据来源

- 乘客量：data.gov.my，Rapid Rail 每日站到站，2026 年 1 月 1 日至 12 月 23 日
- 路网和班次：data.gov.my GTFS，2026 年 12 月 4 日下载，CC BY 4.0
- 每小时比例：data.gov.my，KTM Komuter 2025，CC BY 4.0
- 断线资料：Rapid KL 公告和新闻，链接在 `data/incidents.json`

展示时要写明这些来源。这是学生项目，跟 Rapid KL 和 Prasarana 没有关系。
