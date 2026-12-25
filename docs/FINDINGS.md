# Verified numbers

Every number can be reproduced with the programs in `reference/`, unless stated otherwise.

## 1. The network model finds the right people

The model only looks at the network. It sorts trips on the affected lines into three kinds, which are then compared with the real gates of the day (`fair_check.py`):

| Disruption | Unaffected | Could switch lines | Needed a shuttle |
|---|---|---|---|
| A 26 November | −0.2% | −20.8% | −21.9% |
| B 8 December | −3.1% | −10.0% | −8.3% |
| C 12 May | −2.2% | −10.2% | −14.5% |
| D 28 May | +10.1% | −26.4% | −55.2% |

**We can say**: the model finds which trips are affected. In D, twice as many people were lost among those who could not switch as among those who could.

**We cannot say**:
- That the model predicts how many people stay away.
- That the dispatch plan is proven to work. Nobody has ever sent buses by it.
- That sorting out who "could switch lines" is right every time. In A and B both groups fell by about the same.
- That the numbers for D are accurate. That day was next to a holiday.

## 2. About 8,600 fewer trips on 26 November

Usually about 41,700 trips use that section. That day there were 33,091, about 21% fewer. This only counts people who entered and left on the Kelana Jaya line. The number comes from the large original file and is not in `reference/`.

The whole-network method also counts people who change lines, so its numbers differ: about 55,000 trips affected, of which about 50,700 needed a shuttle. Choose one way of counting when presenting, and say which.

## 3. People let off at the turn-back stations

Shuttle demand on 26 November: Lembah Subang 41%, Subang Jaya 27%, Glenmarie 21%, Ara Damansara 11%. This is the average for the whole day. In the morning more people head downtown, so Subang Jaya's share goes up.

**This sentence is always right**: the two turn-back stations have only about 36% of entries, but over 60% of the shuttle demand.

**Do not use**: "Lembah Subang has 42%". It may not hold in the morning.

## 4. Comparing ways to send buses (8 December, simulated)

About 1,900 people an hour need a shuttle. Single-deckers with 58 people, 70-minute round trip, people per hour left behind (`dispatch_compare.py`):

| Buses | Even split | By station entries | Our method |
|---|---|---|---|
| 6 (announced that day) | 1,638 | 1,638 | 1,638 |
| 18 | 1,251 | 1,165 | 1,041 |
| 24 | 1,115 | 1,065 | 743 |
| 30 | 1,015 | 966 | 445 |
| 36 | 916 | 866 | 147 |

The round trip matters a lot. With the same 18 buses our method leaves 455 people at 42 minutes, 1,041 at 70 and 1,277 at 95.

**Meaning**: with only 6 buses that day, no way of sending them would have helped. The most valuable answer is "many buses are missing, call for help now". How to send them only matters when there are nearly enough.

**We cannot say**:
- "With the same buses we carry many more people". With 6 buses all three ways are exactly the same.
- That "by station entries" is what controllers do. Nobody has confirmed it.
- "Our method is always the best". In 615 settings for 26 November it never lost at the moment with the most people waiting. But with only 1 to 4 buses and a shuttle train, it can leave more people at the end than "by station entries", up to 61 more, because it does not foresee which station the trains will help next.

**The slowest station.** The same total can hide one station that waits hours longer. So among stations that could fill the next bus, it goes to the one with the most people per bus already sent. Hours from 10:20 until nobody waits at the slowest station on 8 December (70-minute round trip, both directions equal, counted on after 3 hours at the same pace with nobody new arriving). Worked out by the page itself, `simulate(..., fair=True)` in `plan.py` gives the same for our method:

| Buses | Even split | By station entries | Our method |
|---|---|---|---|
| 6 (announced that day) | 55 | 55 | 55 |
| 12 | 28 | 28 | 14 |
| 18 | 18 | 14 | 8 |
| 24 | 14 | 11 | 5 |
| 36 | 9 | 8 | 3.5 |

**Do not say anyone waits 55 hours.** The line is repaired after 3 hours and trains take people again. These hours only compare the methods. The page counts up to the repair and then says "Not all cleared before the repair".

With 6 buses there is no difference, and the page says so. In 615 settings each for 26 November and 8 December ours was slower than another method twice, both on 26 November.

People per bus alone, without first asking where the bus can be filled, was tried and dropped: it sometimes sends a bus for the last few people of a station, and then more people wait in total.

**Known limit: buses change station every 10 minutes.** The simulation may move every bus at every step, but a round trip takes 45 to 70 minutes, so in reality it could not. Measured once with a separate script that is not in `reference/`, holding every bus until its round trip is over: with the numbers the page opens with, nothing changes for any of the four days. In 576 settings the peak was higher in 26 (at most 127 people) and the end in 23 (at most 221). With 36 buses on 8 December 911 people are left instead of 864. Emptying the last station can take up to 110 minutes longer. So real results would be slightly worse than shown, never better. The drive between two stations is not counted. This has not been changed.

**The percentage on the panel** (such as "−26% vs entries") only compares the moment with the most people waiting. It is simulated and worked out from the current settings. It is under "Compare other ways to send them", because how many more buses to ask for matters more. It is hidden on a tie and shown with a + when ours is worse. The people left at the end must always be shown beside it. Say "with these settings", never "our method is 26% better".

## 5. How many are missing depends on trains and direction (simulated)

26 November, 6 am to 10 am, buses needed:

| Case | Buses needed |
|---|---|
| Without counting shuttle trains | 25 to 60 |
| With trains of 472 people, both directions equal | 4 to 10 |
| With trains, but 80% heading downtown | 19 to 24 |

This table uses a 30-minute round trip. The drive time on this stretch has not been checked.

On 8 December there was no shuttle train. A 70-minute round trip needs 22 to 52 buses, a 42-minute one 14 to 34. The notices had only 6.

**Meaning**: the answer is very sensitive to trains and direction. The page must show a range and let people change both. Never give a single number.
Source: `plan.py`, 58 people per bus.

## 6. Rules reading text

All 22 texts they had seen were right. Unseen official notices 1/2. Unseen media reports 1/7. Sentences we wrote ourselves 6/10. Of 18 unseen sentences only 1 was right (`exam/speech_blind.json`). The AI (ILMU's ilmu-glm-5.3) got 17 of the same 18, tested on 2026-12-25 with a prompt frozen beforehand. The first attempt lost its connection halfway and gave no answers and no score, so the waiting time was changed and it was taken again. The results are in `exam/results/speech_blind.json`. The AI has not taken the blind test on notices.

## 7. Earlier mistakes, now corrected

- About 41,700 trips use the section, not 17,400.
- "26 November needs 10 to 25 buses" is wrong, because it left out the shuttle trains.
- A single-decker carries about 58 people, not 70.
- The disruption covers about 38% of the day by KTM's shares, not 30%.
- The fault on 8 December did not last 44 minutes. Service was restored at 14:12, with contradicting notices in between.
- The bus round trip on 8 December is not 30 minutes. After checking drive times it became 42 to 95 minutes. The old conclusion "18 buses leave only 42 people" is void.
- Dispatch must look at people already waiting, not only at new arrivals. The old reference method called all buses back when nobody new arrived: on 26 November from 8:00, with 6 buses for 3 hours, 355 people were never picked up. Corrected, they are gone by about 9:40, and with the next correction by about 9:10. The old answers in `expected_plan.json` are kept only to compare, and the method of `expected_plan_backlog.json` was used at the time. In the standard cases for 8 December and 28 May there were never enough buses, so both methods give the same result.
- 36 buses were not enough on 8 December. With 36 from 10:20, 864 people are still waiting after 3 hours and the number keeps rising. Only 52 leave nobody behind (70-minute round trip, both directions equal).
- Shuttle trains with room left must also take people already waiting. The old method only let them take new arrivals: on 12 May from 18:34 without buses, 6,172 people were waiting at the peak and nobody ever picked them up. Corrected, 120 are left at 21:34 and all are gone by about 21:44. 26 November is affected too, 8 December and 28 May are not. That method is in `expected_plan_train.json`.
- Buses must share the wait. The old method always served the longest queue first among equals: on 8 December with 18 buses the slowest station needed about 12 hours, now about 8, with the same total waiting. The page and the talk use the method of `expected_plan_fair.json`.
