# The 90-second talk

Use the "90-second story" in the offline version. **It starts playing as soon as you click it.**
To hold it at the start until you are on stage: click it, press Space to pause, then press the left arrow. Press Space again when you begin. The arrow keys jump one part.
The picture has its own captions, so you can say less than they do. **Do not read the captions out.**

## What to say

| Sec | Picture | Say |
|---|---|---|
| 0–10 | The network lit up | An ordinary Thursday morning. Over thirty thousand people are on KL's trains. |
| 10–20 | A stretch goes black | On 26 November, the track loses power between Lembah Subang and Subang Jaya. |
| 20–40 | Columns rise | Trains turn back and empty out. These people never tapped in here, so entry counts miss them. The two stations have 36% of entries, but roughly 60% or more of the people who need a shuttle. |
| 40–50 | AI fills the form | The controller says one mixed-language sentence. AI fills the form, a person confirms. On 18 unseen sentences AI got 17, rules got 1. |
| 50–60 | Buses go out | A fixed algorithm sends the buses. The shortage depends on how many head downtown, so we show a range. |
| 60–68 | Only 6 buses | On 8 December, only 6 buses were announced. If the line stays cut, over five thousand still wait after three hours. |
| 68–75 | Get help | The peak needs 22 to 52. So the first move is to call for help. |
| 75–90 | Real numbers | On 26 November, about 8,600 fewer trips were made. With public data and no new hardware, we tell controllers sooner where buses should go, and how many are missing. |

## Likely questions

- **Are these numbers real?** The usual numbers and the 8,600 trips come from official gate data. The columns on screen are simulated, and the hourly shares are borrowed from KTM.
- **Is the plan proven to work?** No. Nobody has ever sent buses by it. What we checked is that the network model finds the trips that are affected.
- **Is your way of sending buses better?** With only 6 buses every way is the same. It only matters when there are nearly enough, and ours is not always the best.
- **Was the line really cut that long on 8 December?** We do not know. One official statement says service was back at 10:00, another says trains still turned back. We show both, and the plan assumes the line stayed cut.
- **Why 52 buses?** That is the upper limit when buses are full one way only, with a 70-minute round trip. Other assumptions give other numbers, and all of them can be changed on the panel.
- **Why 40 more buses at the end of the demo video?** That is how many were [added on 10 November 2022](https://www.malaymail.com/news/malaysia/2022/11/10/transport-ministry-rapid-adds-40-free-shuttle-buses-on-kelana-jaya-lrt-route/38745), when 16 Kelana Jaya stations were closed. The cut in the video is an example, and the numbers of people are simulated: 6 buses and a shuttle train every 12 minutes from 8:00, the 40 from 9:00, nobody left at 11:00.
- **Why do all three ways of sending buses give the same number in the demo video?** On 8 December six stations are left and there are six buses, so every way sends one to each. When buses are added, the ways differ, and the panel compares them.
- **Can the AI get the sums wrong?** The AI does no sums, it only fills in the form. Anything not said is "unknown". Nothing is calculated until a person confirms.
- **How was the AI tested?** The prompt was frozen first. The first attempt lost its connection halfway and gave no answers and no score, so we changed the waiting time and took it again.
- **Can the AI read notices?** Yes, but it has not sat a blind test on them yet, so the page asks people to check every field.
- **Are you connected to Rapid KL?** No, this is a student project.

## Do not say

- "The first", "live", "predicts how many fewer people"
- "With the same buses we carry many more people"
- "Controllers now send buses by entry counts"
