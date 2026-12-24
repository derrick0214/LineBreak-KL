"""KL 断线 - 派车计算引擎 (第一步)

输入：平常一天的站到站行程 + 故障路段 + 几个假设
输出：哪个站有多少人要搭巴士、每站派几辆、还差几辆

这里没有 AI。同样的输入永远得到同样的答案。
"""
from __future__ import annotations

import csv
import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Assumptions:
    """全部是假设，不是数据。改了就会影响答案，所以集中放在这里。"""

    window_share: float = 0.38  # 故障时段占全天行程的比例；用 data/hourly_profile_ktm2025.csv 算
    hours: float = 4.0  # 故障几个小时
    north_share: float = 0.50  # 往 Gombak 方向的比例；早上通常会高于 0.5
    seats: int = 58  # 一辆单层巴士载几人（从新闻推算）
    cycle_min: float = 30.0  # 巴士来回一趟几分钟
    train_per_hour: float = 0.0  # 接驳列车每小时能载走几人；有列车时一定要填

    def __post_init__(self):
        if not 0 < self.window_share <= 1:
            raise ValueError("window_share 要在 0 到 1 之间")
        if not 0 <= self.north_share <= 1:
            raise ValueError("north_share 要在 0 到 1 之间")
        if min(self.hours, self.seats, self.cycle_min) <= 0:
            raise ValueError("hours、seats、cycle_min 要大过 0")
        if self.train_per_hour < 0:
            raise ValueError("train_per_hour 不能是负数")

    @property
    def bus_per_hour(self) -> float:
        """一辆巴士每小时载走几人（每趟来回只算载满一次）。"""
        return self.seats * 60 / self.cycle_min


def load_od(path: str) -> dict[tuple[int, int], float]:
    with open(path, encoding="utf-8") as f:
        return {(int(r["from"]), int(r["to"])): float(r["trips"]) for r in csv.DictReader(f)}


def _clip(x: int, lo: int, hi: int) -> int:
    return max(lo, min(hi, x))


def legs(od, lo: int, hi: int) -> dict[tuple[int, int], float]:
    """把每趟行程换成「在哪里上巴士、在哪里下巴士」。

    从远处搭列车来的人，会在折返站 (lo 或 hi) 被放下来，
    所以他们算在折返站，不是算在原本进站的地方。
    """
    if lo >= hi:
        raise ValueError("lo 要小过 hi")
    out: dict[tuple[int, int], float] = {}
    for (o, d), n in od.items():
        a, b = _clip(o, lo, hi), _clip(d, lo, hi)
        if a != b:
            out[a, b] = out.get((a, b), 0.0) + n
    return out


def hourly_legs(od, lo, hi, a: Assumptions) -> dict[tuple[int, int], float]:
    """每小时要接驳的人，按方向比例调整。编号变小 = 往 Gombak。"""
    day = legs(od, lo, hi)
    total = sum(day.values())
    if total == 0:
        return {}
    north = sum(n for (x, y), n in day.items() if y < x)
    south = total - north
    per_hour = max(0.0, total * a.window_share / a.hours - a.train_per_hour)
    out = {}
    for (x, y), n in day.items():
        is_north = y < x
        side, share = (north, a.north_share) if is_north else (south, 1 - a.north_share)
        out[x, y] = per_hour * share * n / side if side else 0.0
    return out


def boardings(hl, lo, hi) -> dict[int, float]:
    out = {s: 0.0 for s in range(lo, hi + 1)}
    for (x, _), n in hl.items():
        out[x] += n
    return out


def buses_needed(hl, lo, hi, a: Assumptions) -> tuple[int, int]:
    """需要几辆：(最少, 最多)。

    最少：巴士每站都停，来回两边都载满。看最挤的那一小段。
    最多：每趟来回只载满一次，每站各算各的。
    真实情况在两者之间。
    """
    peak = 0.0
    for s in range(lo, hi):
        down = sum(n for (x, y), n in hl.items() if x <= s < y)
        up = sum(n for (x, y), n in hl.items() if y <= s < x)
        peak = max(peak, down, up)
    cap = a.bus_per_hour
    return (
        math.ceil(peak / cap - 1e-9),
        sum(math.ceil(n / cap - 1e-9) for n in boardings(hl, lo, hi).values()),
    )


def split_by_weight(weights: dict[int, float], buses: int) -> dict[int, int]:
    """按比例分整数辆，总数一定等于 buses。"""
    total = sum(weights.values())
    if total <= 0:
        raise ValueError("weights 总和要大过 0")
    raw = {s: w / total * buses for s, w in weights.items()}
    out = {s: int(v) for s, v in raw.items()}
    for s in sorted(raw, key=lambda s: (-(raw[s] - out[s]), s))[: buses - sum(out.values())]:
        out[s] += 1
    return out


def split_ours(need: dict[int, float], buses: int, cap: float, floor: int = 1) -> dict[int, int]:
    """我们的方法：先给每个有需要的站保底，再把下一辆派去能多载最多人的站。"""
    out = {s: 0 for s in need}
    left = buses
    for _ in range(floor):
        for s in sorted(need, key=lambda s: -need[s]):
            if left and need[s] > 0:
                out[s] += 1
                left -= 1
    for _ in range(left):
        rest = {s: max(0.0, need[s] - out[s] * cap) for s in need}
        # 能多载的人一样多时，派去剩最多人的站
        s = max(need, key=lambda s: (min(cap, rest[s]), rest[s]))
        if rest[s] <= 0:
            break  # 够了，多的车留作后备
        out[s] += 1
    return out


def left_behind(need, alloc, cap) -> float:
    return sum(max(0.0, need[s] - alloc[s] * cap) for s in need)


def plan(od, entries, lo, hi, buses: int, a: Assumptions = Assumptions(), floor: int = 1) -> dict:
    if buses < 0:
        raise ValueError("buses 不能是负数")
    hl = hourly_legs(od, lo, hi, a)
    need = boardings(hl, lo, hi)
    cap = a.bus_per_hour
    low, high = buses_needed(hl, lo, hi, a)
    ways = {
        "平均派": split_by_weight({s: 1.0 for s in need}, buses),
        "按进站人数派": split_by_weight({s: entries[s] for s in need}, buses),
        "我们的方法": split_ours(need, buses, cap, floor),
    }
    return {
        "need": need,
        "need_total": sum(need.values()),
        "buses_needed": (low, high),
        "short": (max(0, low - buses), max(0, high - buses)),
        "plans": {k: {"buses": v, "left": left_behind(need, v, cap)} for k, v in ways.items()},
    }
