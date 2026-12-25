"""KL 断线：派车参考计算（F3、F4、F5、F12），四场断线都能用。

步骤：
1. 每条上车/下车需求 x 那个小时的比例 = 每小时人数，再按方向比例调整
2. 先让接驳列车载。列车每个方向的运力，用最挤的一段来算
3. 剩下的给巴士：先保底，再派去能多载最多人的站
   count_waiting=True 时，已经在等的人也算进去
   count_waiting=False 是旧算法，只看新到的人，会让巴士闲着、人还在等。只留给测试对照
   train_waiting=True 时，列车载完新到的人还有空位，就载在等的人（面板和重播两个都开）
   train_waiting=False 是旧算法，列车有空位也不载在等的人。只留给测试对照
4. 每 10 分钟滚动一次积压；巴士还没到，就不算运力

全部是模拟，没有真实的每站排队人数可以核对。
"""
from __future__ import annotations

import json
import math
from collections import defaultdict

import dispatch as D
from network import Network, roll, rows, split
from scenarios import SCENARIOS

HUB = "KJ13"  # Masjid Jamek。离它越来越近 = 往市中心


def segment_graph(net, closed):
    g = defaultdict(set)
    for e in closed:
        a, b = (net.gate[p] for p in e)
        g[a].add(b)
        g[b].add(a)
    return g


def walk(g, a, b):
    """断口路段里，从 a 到 b 经过的闸口。"""
    todo, seen = [(a, [a])], {a}
    while todo:
        x, p = todo.pop(0)
        if x == b:
            return p
        for y in sorted(g[x] - seen):
            seen.add(y)
            todo.append((y, p + [y]))
    raise ValueError(f"{a} 到 {b} 不在断口路段里")


def loads(legs, g):
    """每一段、每个方向，有多少人。"""
    load = defaultdict(float)
    for (a, b), n in legs.items():
        p = walk(g, a, b)
        for e in zip(p, p[1:]):
            load[e] += n
    return load


def peak_load(legs, g):
    """最挤的一段、一个方向，有多少人。"""
    return max(loads(legs, g).values(), default=0.0)


def city_side(net, legs):
    """哪些需求是往市中心的。"""
    dist, _ = net.tree(HUB)
    far = lambda gate: min(dist[p] for p in net.at_gate[gate])
    return {k: far(k[1]) < far(k[0]) for k in legs}


def per_hour(legs, city, share, city_share):
    """某一小时的需求。share = 那小时占全天的比例。"""
    total = sum(legs.values())
    side = {c: sum(n for k, n in legs.items() if city[k] == c) for c in (True, False)}
    out = {}
    for k, n in legs.items():
        w = city_share if city[k] else 1 - city_share
        out[k] = total * share * w * n / side[city[k]]
    return out


def after_train(hourly, city, g, stations, train_per_hour):
    """扣掉接驳列车载走的人。只有上车站和下车站都在列车路线上才算。"""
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
    """列车载完新到的人，剩下的空位载多少在等的人。每一段都不能超载，在等的人按比例上车。

    waiting、new、left 都是这一步里的人数；left = 新到的人里列车没载走的。
    """
    out = {}
    for c in (True, False):
        ride = {k: n for k, n in waiting.items() if n > 0 and city[k] == c and k[0] in stations and k[1] in stations}
        used = loads({k: new[k] - left[k] for k in new if city[k] == c and k[0] in stations and k[1] in stations}, g)
        want = loads(ride, g)
        f = min([1.0] + [max(0.0, train_per_step - used[e]) / n for e, n in want.items()])
        out.update({k: n * f for k, n in ride.items()})
    return out


def simulate(net, legs, closed, start_min, minutes, buses, *, train=None, seats=58, cycle_min=30.0, city_share=0.5, step=10, count_waiting=False, train_waiting=False):
    """buses = [(几辆, 开始后几分钟到)]；train = (站, 几分钟一班, 一列载几人) 或 None"""
    hour = {int(r["hour"]): float(r["share_percent"]) / 100 for r in rows("hourly_profile_ktm2025.csv")}
    g, city = segment_graph(net, closed), city_side(net, legs)
    cap = seats * 60 / cycle_min
    stations = sorted({a for a, _ in legs})
    steps = range(0, minutes, step)
    need, load, low, high = [], [], 0, 0
    waiting = {k: 0.0 for k in legs}  # 每条需求还有几人在等
    at_gate = lambda x: {s: sum(n for (a, _), n in x.items() if a == s) for s in stations}
    for t in steps:
        h = (start_min + t) // 60 % 24
        x = per_hour(legs, city, hour[h], city_share)
        if train:
            new, on_train = x, train[2] * 60 / train[1]
            x = after_train(new, city, g, set(train[0]), on_train)
            if train_waiting:
                part = lambda y: {k: n * step / 60 for k, n in y.items()}
                for k, n in spare_seats(waiting, part(new), part(x), city, g, set(train[0]), on_train * step / 60).items():
                    waiting[k] -= n
        b, w = at_gate(x), at_gate(waiting)
        have = sum(n for n, at in buses if at <= t)
        need.append(b)
        # 在等的人要在这一步内载走，所以换算成每小时
        want = {s: b[s] + w[s] * 60 / step for s in stations} if count_waiting else b
        load.append(D.split_ours(want, have, cap))
        # 巴士不挑人：同一个站的人，按比例上车
        here = {s: b[s] * step / 60 + w[s] for s in stations}
        stay = {s: roll([here[s]], [load[-1][s] * cap * step / 60])[0] / here[s] if here[s] else 0.0 for s in stations}
        waiting = {k: (x[k] * step / 60 + n) * stay[k[0]] for k, n in waiting.items()}
        low = max(low, math.ceil(peak_load(x, g) / cap - 1e-9))
        high = max(high, sum(math.ceil(n / cap - 1e-9) for n in b.values()))
    left = at_gate(waiting)
    owned = sum(n for n, _ in buses)
    return {
        "need_total": round(sum(sum(b.values()) for b in need) * step / 60, 1),
        "first_step_need_per_hour": {s: round(n, 1) for s, n in need[0].items()},
        "first_step_buses": load[0],
        "left_at_end": {s: round(n, 1) for s, n in left.items()},
        "left_at_end_total": round(sum(left.values()), 1),
        "buses_needed": [low, high],
        "short": [max(0, low - owned), max(0, high - owned)],
    }


KJ = lambda a, b: [f"KJ{i:02d}" for i in range(a, b + 1)]
CASES = {
    # 名字: (断线, 开始分钟, 几分钟, 巴士, 其他)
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


def run(count_waiting=False, train_waiting=False):
    net, cache, out = Network(), {}, {}
    for name, (k, start, mins, buses, kw) in CASES.items():
        if k not in cache:
            c = net.closed(SCENARIOS[k][1])
            od = [(r["from"], r["to"], float(r["normal"])) for r in rows(f"od_incident_{k}.csv")]
            cache[k] = (split(net, od, c)[1], c)
        legs, c = cache[k]
        out[name] = {"input": {"incident": k, "start_min": start, "minutes": mins, "buses": buses, **kw},
                     "output": simulate(net, legs, c, start, mins, buses, count_waiting=count_waiting, train_waiting=train_waiting, **kw)}
    return out


if __name__ == "__main__":
    # 前两个是旧算法，只留给对照；最后一个是面板和重播用的
    for name, switches in (
        ("expected_plan.json", {}),
        ("expected_plan_backlog.json", {"count_waiting": True}),
        ("expected_plan_train.json", {"count_waiting": True, "train_waiting": True}),
    ):
        r = run(**switches)
        with open(name, "w", encoding="utf-8", newline="\n") as f:
            json.dump(r, f, ensure_ascii=False, indent=1)
        print(name)
        for k, v in r.items():
            o = v["output"]
            print(f"{k:22s} need {o['need_total']:8.0f}  left {o['left_at_end_total']:8.0f}  needed {o['buses_needed']} short {o['short']}  first {o['first_step_buses']}")
