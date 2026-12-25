# 90 秒演讲稿

画面用离线版的“90-second story”（90 秒故事），**点下去就会开始播**。
想先停在开头等上台：点进去后按空白键停住，再按左键回到开头；要讲时按空白键开始。左右键可以跳一段。
画面自己有英文字幕，所以讲的话可以比字幕少。**不要照着字幕念。**

## 华语

| 秒 | 画面 | 讲 |
|---|---|---|
| 0–10 | 路网亮着 | 平常的星期四早上，三万多人在 KL 的列车上。 |
| 10–20 | 一段变黑 | 11 月 26 日，Lembah Subang 至 Subang Jaya 断电，列车过不去。 |
| 20–40 | 人柱升高 | 列车只能掉头，把整车人放下来。他们没有在这里刷卡，所以只看进站人数，就看不到他们。这两个站只占进站的 36%，却占接驳需求的约六成或以上。 |
| 40–50 | AI 填表 | 调度员混着语言说一句话，AI 填表，人确认了才计算。没看过的 18 句，AI 对 17 句，规则只对 1 句。 |
| 50–60 | 巴士出动 | 固定的算法算出每个站派几辆。缺多少要看多少人往市中心，所以我们给范围，不给一个假的准数。 |
| 60–68 | 只有 6 辆 | 12 月 8 日，公告里只有 6 辆。如果一直断着，三小时后还有五千多人在等。 |
| 68–75 | 求增援 | 最忙时要 22 至 52 辆。所以第一件事不是怎么分，是马上求增援。 |
| 75–90 | 真实数字 | 11 月 26 日那天，真的少了约 8,600 趟行程。我们只用公开资料，不用新硬件，让调度员早一点知道：巴士该去哪里，还差几辆。 |

## English

| Sec | Say |
|---|---|
| 0–10 | An ordinary Thursday morning. Over thirty thousand people are on KL's trains. |
| 10–20 | On 26 November, the track loses power between Lembah Subang and Subang Jaya. |
| 20–40 | Trains turn back and empty out. These people never tapped in here, so entry counts miss them. The two stations have 36% of entries, but roughly 60% or more of the people who need a shuttle. |
| 40–50 | The controller says one mixed-language sentence. AI fills the form, a person confirms. On 18 unseen sentences AI got 17, rules got 1. |
| 50–60 | A fixed algorithm sends the buses. The shortage depends on how many head downtown, so we show a range. |
| 60–68 | On 8 December, only 6 buses were announced. If the line stays cut, over five thousand still wait after three hours. |
| 68–75 | The peak needs 22 to 52. So the first move is to call for help. |
| 75–90 | On 26 November, about 8,600 fewer trips were made. With public data and no new hardware, we tell controllers sooner where buses should go, and how many are missing. |

## 会被问到的

- **这些人数是真的吗？** 平常人数和 8,600 趟来自官方闸机资料。画面上的人柱是模拟，每小时的比例借用 KTM 的资料。
- **派法有没有证实有效？** 没有。没有人真的照它派过车。我们证实的是：路网模型找得出哪些行程受影响。
- **你们的派法比较好吗？** 巴士只有 6 辆时，怎么派都一样。车接近足够时才看得出分别，而且不是每次都最好。
- **12 月 8 日真的断了那么久吗？** 不知道。有一份官方声明说 10 点已恢复，另一份说列车还在掉头。我们两份都显示，派车是假设它一直断着。
- **为什么是 52 辆？** 那是只有一边载满时的上限，巴士来回用 70 分钟。换了假设，数字就会变，面板上都能调。
- **AI 会不会算错？** AI 不算数，只填表。没说的填“不知道”。人确认了才计算。
- **AI 考试怎么考？** 提示词先冻结再考。第一次考到一半断线，没有答案也没有算分，改了等待时间后重考一次。
- **AI 会读公告吗？** 可以读，但还没盲测，所以画面会提醒每一格都要核对。
- **跟 Rapid KL 有关系吗？** 没有，这是学生项目。

## 不要说

- “第一个”“实时”“预测会少多少人”
- “同样的巴士，我们能多载很多人”
- “调度员现在是按进站人数派车”
