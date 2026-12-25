# KL 断线

LRT 断线时，告诉营运调度员三件事：**人会在哪里被放下来，巴士该派去哪里，还差几辆。**
参加 PIPress AI for Research & Engineering（吉隆坡，2027 年 1 月 23 至 24 日）。

跟用户沟通用简体中文，短句，不用术语。用户是计算机系学生，会 Java、Python、JavaScript。

## 先读

1. `docs/PLAN.md`：范围、需求、画面、阶段
2. `docs/FINDINGS.md`：已经证实的数字，和不能说的话
3. `data/incidents.json`、`data/assumptions.json`

## 铁规则

- **AI 不算数**。客流、转线、派车全部由固定算法计算。AI 只把文字变成结构化状态，而且要人确认后才进入计算。
- **不编数据**。找不到就显示"不知道"。假设值从 `data/assumptions.json` 读，画面上能看到、能调整。
- **模拟就写模拟**。没有 LRT 实时位置和每小时人数，不能写"实时"。
- **不能说"第一个"**。已经有类似项目，见 `docs/PLAN.md`。
- **接驳列车一定要算**。一列车能载 472 至 976 人，一辆单层巴士约 58 人。漏掉列车，缺车数字会夸大。
- **不是官方产品**。不用 Rapid KL 或 Prasarana 的标志，页脚写明是学生项目。
- API key 只放在 `.env`，不提交，不出现在前端代码里。

## 数据的坑

- `stations.csv` 的 `id` 是月台，`gate_id` 是闸口。Ampang 和 Sri Petaling 共用 AG01 至 AG11 的闸口和轨道，断一条就两条都断。
- 站到站文件用的是 `gate_id`。
- `normal` 已经按其他路线的当天人流校正。所以"其他路线没变化"不能当证据，公平的数字在 `reference/fair_check.json`。
- `estimated = 1` 是用反方向人数代替的。Putrajaya 线（PYL）内部的行程大多缺失，点断这条线时要显示警告。
- Shah Alam 线（SA）没有跟其他线之间的行程。
- 每小时比例来自 KTM，不是 LRT。
- 每场断线的巴士来回时间不同，看 `assumptions.json` 的 `by_incident`。A 和 C 还没查过，画面上要标"假设"。
- `exam/speech_blind.json` 是盲测题，阶段 6 考试前不要打开。
- 5 月 28 日，从 Putra Heights 来的列车停在 SP15，再转接驳列车到 SP12。参考计算把这些人直接算在 SP12。

## 技术

- Vite、React、TypeScript、MapLibre GL、deck.gl、Vitest、Playwright
- 核心计算在 `src/engine/`，纯函数，不碰画面，不碰网络
- 没有网络也要能重播：底图加载失败时，用深色背景加路线，不能白屏
- 随机光点用固定种子，每次重播都一样

## 完成的标准

每个阶段都要：测试通过，自己打开画面截图看过，再告诉用户怎么看、哪里还不行。
正式版的计算必须跟 `reference/expected.json` 和 `reference/expected_plan_train.json` 一致。两个旧算法只留给测试：`countWaiting: false` 跟 `reference/expected_plan.json` 一致，`trainTakesWaiting: false` 跟 `reference/expected_plan_backlog.json` 一致。误差不超过 1 人或 0.1 个百分点。不一致就修正式版，不要改答案。

```
cd reference && python -m pytest     # 参考答案，要先 pip install pytest
npm test                             # 正式版
npm run dev
```
