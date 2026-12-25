"""LineBreak KL: reference dispatch calculation (F3, F4, F5, F12) for all four disruptions.

Steps:
1. Each boarding/alighting demand x that hour's share = people per hour, then adjusted by direction
2. Shuttle trains load first. Their capacity each way is set by the most crowded track
3. Buses take the rest: minimums first, then wherever a bus carries the most extra people
   With count_waiting=True, people already waiting count too
   count_waiting=False is an old method that only looks at new arrivals and leaves buses idle while people wait. Kept only so tests can compare
   With train_waiting=True, a train with room left after the new arrivals takes people already waiting (the panel and the replay use both)
   train_waiting=False is an old method where trains with room do not take people already waiting. Kept only so tests can compare
   With fair=True the wait is shared: split_fair instead of split_ours (the panel and the replay use this too).
   split_ours sends every bus to the largest queue until it is as short as the next one, so one station can wait for hours longer.
   Never at the cost of more people waiting: if that happens in any step, the whole plan falls back to split_ours.
   It happens in few cases, because who is left behind changes how many the shuttle train can pick up
4. The backlog rolls forward every 10 minutes. Buses that have not arrived add no capacity

All simulated. There are no real queue counts per station to check against.
"""
from __future__ import annotations

import json
import math
import os
from collections import defaultdict

import dispatch as D
from network import Network, roll, rows, split
from scenarios import SCENARIOS

HUB = "KJ13"  # Masjid Jamek. Getting closer to it = heading downtown


def segment_graph(net, closed):
    g = defaultdict(set)
    for e in closed:
        a, b = (net.gate[p] for p in e)
        g[a].add(b)
        g[b].add(a)
    return g


def walk(g, a, b):
    """Inside the break, the gates passed on the way from a to b."""
    todo, seen = [(a, [a])], {a}
    while todo:
        x, p = todo.pop(0)
        if x == b:
            return p
        for y in sorted(g[x] - seen):
            seen.add(y)
            todo.append((y, p + [y]))
    raise ValueError(f"{a} to {b} is not inside the break")


def loads(legs, g):
    """People on each track in each direction."""
    load = defaultdict(float)
    for (a, b), n in legs.items():
        p = walk(g, a, b)
        for e in zip(p, p[1:]):
            load[e] += n
    return load


def peak_load(legs, g):
    """People on the most crowded track in one direction."""
    return max(loads(legs, g).values(), default=0.0)


def city_side(net, legs):
    """Which demands head downtown."""
    dist, _ = net.tree(HUB)
    far = lambda gate: min(dist[p] for p in net.at_gate[gate])
    return {k: far(k[1]) < far(k[0]) for k in legs}


def per_hour(legs, city, share, city_share):
    """Demand in a given hour. share = that hour's share of the day."""
    total = sum(legs.values())
    side = {c: sum(n for k, n in legs.items() if city[k] == c) for c in (True, False)}
    out = {}
    for k, n in legs.items():
        w = city_share if city[k] else 1 - city_share
        out[k] = total * share * w * n / side[city[k]]
    return out


def after_train(hourly, city, g, stations, train_per_hour):
    """Takes off the people carried by shuttle trains. Counts only if both stations are on the train's route."""
    out = dict(hourly)
    for c in (True, False):
        ride = {k: n for k, n in hourly.items() if city[k] == c and k[0] in stations and k[1] in stations}
        peak = peak_load(ride, g)
        if peak:
            f = min(1.0, train_per_hour / peak)
            for k, n in ride.items():
                out[k] = n * (1 - f)
    return out


def spare_seats(waiting, new, left, city, g, stations, train_per_step):
    """After the new arrivals, how many waiting people fit into the trains' spare room. No track may be overloaded, and they board in proportion.

    waiting, new and left are people in this step. left = new arrivals the trains did not take.
    """
    out = {}
    for c in (True, False):
        ride = {k: n for k, n in waiting.items() if n > 0 and city[k] == c and k[0] in stations and k[1] in stations}
        used = loads({k: new[k] - left[k] for k in new if city[k] == c and k[0] in stations and k[1] in stations}, g)
        want = loads(ride, g)
        f = min([1.0] + [max(0.0, train_per_step - used[e]) / n for e, n in want.items()])
        out.update({k: n * f for k, n in ride.items()})
    return out


def simulate(net, legs, closed, start_min, minutes, buses, *, fair=False, **kw):
    """fair=True returns two more numbers, so the old answer files stay as they are."""
    old, waiting, slowest = simulate_with(D.split_ours, net, legs, closed, start_min, minutes, buses, **kw)
    if not fair:
        return old
    new, waiting_new, slowest_new = simulate_with(D.split_fair, net, legs, closed, start_min, minutes, buses, **kw)
    shared = all(n <= o + 1 for n, o in zip(waiting_new, waiting))
    return {**(new if shared else old), "slowest_station_min": slowest_new if shared else slowest, "wait_shared": shared}


def simulate_with(split_buses, net, legs, closed, start_min, minutes, buses, *, train=None, seats=58, cycle_min=30.0, city_share=0.5, step=10, count_waiting=False, train_waiting=False):
    """buses = [(how many, minutes after the start when they arrive)]; train = (stations, minutes between trains, people per train) or None"""
    hour = {int(r["hour"]): float(r["share_percent"]) / 100 for r in rows("hourly_profile_ktm2025.csv")}
    g, city = segment_graph(net, closed), city_side(net, legs)
    cap = seats * 60 / cycle_min
    stations = sorted({a for a, _ in legs})
    steps = range(0, minutes, step)
    need, load, low, high = [], [], 0, 0
    queues, by_train = [], {s: 0.0 for s in stations}
    waiting = {k: 0.0 for k in legs}  # People still waiting, per demand
    at_gate = lambda x: {s: sum(n for (a, _), n in x.items() if a == s) for s in stations}
    for t in steps:
        h = (start_min + t) // 60 % 24
        x = per_hour(legs, city, hour[h], city_share)
        before = at_gate(waiting)
        demand = at_gate(x)
        if train:
            new, on_train = x, train[2] * 60 / train[1]
            x = after_train(new, city, g, set(train[0]), on_train)
            if train_waiting:
                part = lambda y: {k: n * step / 60 for k, n in y.items()}
                for k, n in spare_seats(waiting, part(new), part(x), city, g, set(train[0]), on_train * step / 60).items():
                    waiting[k] -= n
        b, w = at_gate(x), at_gate(waiting)
        by_train = {s: (demand[s] - b[s]) * step / 60 + before[s] - w[s] for s in stations}
        have = sum(n for n, at in buses if at <= t)
        need.append(b)
        # People waiting should be gone within this step, so turn them into a rate per hour
        want = {s: b[s] + w[s] * 60 / step for s in stations} if count_waiting else b
        load.append(split_buses(want, have, cap))
        # Buses do not choose: people at a station board in proportion
        here = {s: b[s] * step / 60 + w[s] for s in stations}
        stay = {s: roll([here[s]], [load[-1][s] * cap * step / 60])[0] / here[s] if here[s] else 0.0 for s in stations}
        waiting = {k: (x[k] * step / 60 + n) * stay[k[0]] for k, n in waiting.items()}
        queues.append(at_gate(waiting))
        low = max(low, math.ceil(peak_load(x, g) / cap - 1e-9))
        high = max(high, sum(math.ceil(n / cap - 1e-9) for n in b.values()))
    left = at_gate(waiting)
    owned = sum(n for n, _ in buses)

    def clear_after(s):
        """Minutes until nobody waits at a station. If people are left at the end, count on at the same pace with nobody new arriving."""
        busy = [i for i, q in enumerate(queues) if q[s] > 0.5]
        if not busy:
            return 0
        if busy[-1] < len(queues) - 1:
            return (busy[-1] + 2) * step
        pace = load[-1][s] * cap / 60 + by_train[s] / step
        return minutes + left[s] / pace if pace > 0 else math.inf

    slowest = max((clear_after(s) for s in stations), default=0)
    out = {
        "need_total": round(sum(sum(b.values()) for b in need) * step / 60, 1),
        "first_step_need_per_hour": {s: round(n, 1) for s, n in need[0].items()},
        "first_step_buses": load[0],
        "left_at_end": {s: round(n, 1) for s, n in left.items()},
        "left_at_end_total": round(sum(left.values()), 1),
        "buses_needed": [low, high],
        "short": [max(0, low - owned), max(0, high - owned)],
    }
    return out, [sum(q.values()) for q in queues], None if slowest == math.inf else round(slowest, 1)


KJ = lambda a, b: [f"KJ{i:02d}" for i in range(a, b + 1)]
CASES = {
    # name: (disruption, start minute, minutes, buses, other)
    "A_no_train": ("A", 360, 240, [(6, 0)], {}),
    "A_train_472": ("A", 360, 240, [(6, 0)], {"train": (KJ(25, 28), 12, 472)}),
    "A_train_472_city80": ("A", 360, 240, [(6, 0)], {"train": (KJ(25, 28), 12, 472), "city_share": 0.8}),
    "B_6_buses": ("B", 620, 230, [(6, 0)], {"cycle_min": 70.0}),
    "B_12_buses_3_late": ("B", 620, 230, [(9, 0), (3, 20)], {"cycle_min": 70.0}),
    "B_18_buses": ("B", 620, 230, [(18, 0)], {"cycle_min": 70.0}),
    "B_18_buses_fast": ("B", 620, 230, [(18, 0)], {"cycle_min": 42.0}),
    "B_18_buses_slow": ("B", 620, 230, [(18, 0)], {"cycle_min": 95.0}),
    "C_train_472": ("C", 1110, 240, [(0, 0)], {"train": (KJ(15, 16), 6, 472)}),
    "D_8_buses": ("D", 370, 240, [(8, 0)], {"cycle_min": 45.0}),
}


def run(count_waiting=False, train_waiting=False, fair=False):
    net, cache, out = Network(), {}, {}
    for name, (k, start, mins, buses, kw) in CASES.items():
        if k not in cache:
            c = net.closed(SCENARIOS[k][1])
            od = [(r["from"], r["to"], float(r["normal"])) for r in rows(f"od_incident_{k}.csv")]
            cache[k] = (split(net, od, c)[1], c)
        legs, c = cache[k]
        out[name] = {"input": {"incident": k, "start_min": start, "minutes": mins, "buses": buses, **kw},
                     "output": simulate(net, legs, c, start, mins, buses, count_waiting=count_waiting, train_waiting=train_waiting, fair=fair, **kw)}
    return out


if __name__ == "__main__":
    # The first three are old methods, kept only to compare. The last one is used by the panel and the replay
    for name, switches in (
        ("expected_plan.json", {}),
        ("expected_plan_backlog.json", {"count_waiting": True}),
        ("expected_plan_train.json", {"count_waiting": True, "train_waiting": True}),
        ("expected_plan_fair.json", {"count_waiting": True, "train_waiting": True, "fair": True}),
    ):
        r = run(**switches)
        # Leave a file alone if nothing in it would change
        if not (os.path.exists(name) and json.load(open(name, encoding="utf-8")) == json.loads(json.dumps(r))):
            with open(name, "w", encoding="utf-8", newline="\n") as f:
                json.dump(r, f, ensure_ascii=False, indent=1)
        print(name)
        for k, v in r.items():
            o = v["output"]
            print(f"{k:22s} need {o['need_total']:8.0f}  left {o['left_at_end_total']:8.0f}  needed {o['buses_needed']} short {o['short']}  first {o['first_step_buses']}")
