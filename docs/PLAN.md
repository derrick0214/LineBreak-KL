# LineBreak KL: the plan

## 1. Summary

- **User**: the operations controller, and nobody else
- **Scope**: shows KL's 7 LRT, MRT and Monorail lines, replays 4 real disruptions, and lets you cut any segment yourself
- **In one sentence**: when the LRT breaks, whole trains are emptied at the turn-back stations. We tell the controller at once where buses should go and how many are missing.

## 2. Why buses go to the wrong place today

Trains turn back at both ends of the break and let everyone off. Those people never tapped in there, so looking only at entries misses them.

On 26 November the two turn-back stations had only about 36% of the entries at the 4 stations, but 60% to 69% of the shuttle demand.

## 3. Existing projects

| Project | What it does | How it differs |
|---|---|---|
| Metropolis (github.com/kiankyars/metropolis) | 3D simulation of the San Francisco Bay Area where you can cut tracks and add buses | Not KL. Its description mentions no replays of real disruptions and no multilingual notices |
| LRT Companion (github.com/direenvy/lrtcompanion) | A final-year project at APU that spots faults and helps passengers find another route | Helps passengers, not controllers |
| Lintas (github.com/5hadowblaze/lintas-klang-valley) | 3D traffic simulation of the Klang Valley | Its description mentions no disruptions |
| LRT Kelana Jaya Monitor (github.com/DNIMUZ/lrt-kelana-jaya-monitor) | Analyses ridership and complaints on Threads | Analysis only, no dispatch |
| Mini Tokyo 3D (github.com/nagix/mini-tokyo-3d) | Live 3D map of public transport in Tokyo | Shows where trains are and whether they are late. Its description mentions no waiting passengers and no buses to send |

Look at how they work, but **do not copy code**.

## 4. In and out of scope

**In**: the network of 7 lines, 4 replays, cutting a segment, switching lines, rolling backlog, dispatch, range of missing buses, spoken input in three languages.

**Out**: predicting faults, cutting two or more places at once, notifying passengers, chatbots, live positions, KTM, ERL, BRT.

## 5. How a controller uses it

1. Paste the notice. The system reads out the closed section and the turn-back stations.
2. The controller checks it and corrects mistakes directly.
3. The controller says which buses are on hand, for example "only 12 left, 3 of them 20 minutes away".
4. Choose the expected time: 1, 2 or 3 hours.
5. The system shows who can switch lines, who is stuck at which station, the buses and backlog for every period, and how many are missing.
6. When things change, it is worked out again.

## 6. Features

| No. | Feature | Priority |
|---|---|---|
| F1 | Read the closed section and the turn-back stations from a notice | Must |
| F2 | Read the number of buses and arrival times from what the controller says | Must |
| F3 | People per hour who need a shuttle at each station | Must |
| F4 | Assign buses, at least one for every station with demand | Must |
| F5 | How many are missing, as a range | Must |
| F6 | Whole-network calculation: who can switch lines, who needs a shuttle | Must |
| F7 | 3D network, replay of 26 November | Must |
| F8 | Replays of the other three | Should |
| F9 | Cut any segment | Should |
| F10 | Change the number of buses and the time | Should |
| F11 | Show the real loss of the day | Should |
| F12 | Rolling backlog every 10 minutes | Must |

## 7. Calculation

1. Run a shortest path from every gate and find the trips that pass the break.
2. Remove the break and run it again. Up to 15 extra minutes counts as able to switch lines, anything more needs a shuttle.
3. People who need a shuttle are counted at the last station before the break on their usual path.
4. Demand per hour = people per day × that hour's share.
5. Take off what the shuttle trains carry first. Only the rest is for buses. A train with room left after the new arrivals takes people already waiting.
6. Every station gets one bus first, then each next bus goes where it carries the most extra people. If several stations could fill it, it goes to the one with the most people per bus already sent, so the wait is shared. A station with enough buses gets no more. People already waiting count: no bus may be idle while someone waits. If sharing would leave more people waiting in total than the old method at any moment, the old method is used.
7. Every 10 minutes: backlog = max(0, backlog before + new arrivals − capacity in place).
8. Range of missing buses: lowest = full both ways, highest = full one way only.

Reference programs: `network.py` works out switching lines, `plan.py` the shuttle trains, dispatch, backlog and shortage. `dispatch.py` is an earlier single-line version, and `plan.py` only uses its dispatch function `split_ours`.

Reference answers: `expected.json` for switching lines, `expected_plan_fair.json` for dispatch, 10 cases in all. `expected_plan.json`, `expected_plan_backlog.json` and `expected_plan_train.json` are old methods kept only to compare.

## 8. The look

**Feeling**: a city late at night, quiet and precise, like a control room. No purple gradients, no wall of cards, no neon text.

- The whole screen is the map, tilted by about 50 degrees. The panel is a single strip on the right and can be closed.
- The 7 lines use the official colours in `lines.geojson`, toned down. Red is only for the break.
- One dot stands for a fixed number of people, stated in the legend.
- **The main character is the column of people at a turn-back station**: its height is the backlog, with the number right beside it.
- Buses drive back and forth across the break. Only buses that are running are drawn.
- Night is the main look. A day version means the same things in light colours.

**The 90-second story** (no button leads to it any more, only `#talk`)

| Sec | Picture | Text |
|---|---|---|
| 0–10 | KL's whole network lit up, dots moving | An ordinary Thursday |
| 10–20 | The camera flies to Subang Jaya and Lembah Subang, that stretch goes black | 26 November, the track loses power |
| 20–40 | Trains turn back on both sides, people pour out, two columns rise together | Two stations have 36% of entries but over 60% of the shuttle demand |
| 40–60 | The controller says how many buses there are, the plan appears, buses go out | Where to send them, and how many are missing |
| 60–75 | 8 December: only 6 buses and the backlog keeps rising. With 52 from the start the columns do not rise | 6 are far too few, so call for help first |
| 75–90 | Everything stops and the real number appears | About 8,600 fewer trips that day |

The story runs on a fixed timeline that can be paused, dragged and jumped. It respects `prefers-reduced-motion`.

## 9. Stages

Every stage can be shown on its own. **Do not go on before it passes.**

| Stage | What | Pass mark |
|---|---|---|
| 1 | Write F3, F4, F5, F6 and F12 in TypeScript | Matches `expected.json` and `expected_plan.json`, one cut takes under 1 second |
| 2 | 3D network and the replay of 26 November | Someone new can say where the line broke and where people are let off. Plays without a network |
| 3 | Dispatch panel: buses, time, round trip, three methods compared, real loss | Changing a number changes the picture and the plan. Assumptions are visible |
| 4 | The other three replays, with the contradicting notices of 8 December | The contradiction is shown as it is, without choosing a truth |
| 5 | Cut any segment | Putrajaya and Shah Alam show a data warning by themselves |
| 6 | The AI reads speech and unusual notices, tested side by side with the rules | Kept only if the AI scores higher than the rules. Can be filled in by hand without a key |
| 7 | Video, offline version, talk | Told in 90 seconds, and can be shown without a network |

The exam in stage 6:
- The rules are in `reference/notice_rules.py`. They have seen every question in `exam/notices_seen.json`, so those 22 are not a blind test.
- The blind test on notices uses `exam/unseen_notices.csv`. The user and one other person write the answers first, then the AI is tested.
- The blind test on speech uses the 18 sentences in `exam/speech_blind.json`. The rules got only 1 right. `speech_practice.json` is only for practice.
- Blind questions must not be used as examples in the prompt. Freeze the prompt, take the test once and record the score honestly.
- Four things are read from speech: buses now, when each batch arrives, time until repaired, and minutes for a bus round trip. Anything not said is "unknown", never 0.
- Questions 17 and 18 can be read another way. They are marked by the reference answers, but the confirmation must be easy to change.
- When unsure, the AI answers "unknown". It must not guess.

## 10. Judging criteria

| Criterion | What we show |
|---|---|
| Problem/Research Value | About 8,600 fewer trips in one day |
| Reasoning & Method | Counts passengers at the turn-back stations, not only entries |
| Evidence | Official passenger data, official notices, 4 real disruptions |
| AI Use | Turns multilingual, changing notices and speech into a state confirmed by a person |
| Verification | The network model compared with real gates, and rules and AI in the same exam |
| Originality | Replays of real KL disruptions, plus dispatch from the turn-back stations |
| Feasibility & Impact | Public data only, no new hardware. The real impact still needs interviews |
| Communication | The 90-second story |

## 11. Still missing, to be filled in by the user

- Drive times not checked yet: Subang Jaya to Lembah Subang, Bangsar to KL Sentral, Hang Tuah to Pandan Jaya
- Opinions from 2 or 3 people in the industry or lecturers
