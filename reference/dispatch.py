"""LineBreak KL - dispatch calculation (step 1)

In: station-to-station trips of an ordinary day + the broken section + a few assumptions
Out: how many people need a bus at each station, buses per station, and how many are missing

There is no AI here. The same input always gives the same answer.
"""
from __future__ import annotations

import csv
import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Assumptions:
    """All of these are assumptions, not data. Changing them changes the answer, so they are kept in one place."""

    window_share: float = 0.38  # Share of the day's trips during the disruption, from data/hourly_profile_ktm2025.csv
    hours: float = 4.0  # Hours the disruption lasts
    north_share: float = 0.50  # Share heading for Gombak, usually above 0.5 in the morning
    seats: int = 58  # People per single-decker bus (worked out from news)
    cycle_min: float = 30.0  # Minutes for a bus round trip
    train_per_hour: float = 0.0  # People per hour carried by shuttle trains. Must be filled in when they run

    def __post_init__(self):
        if not 0 < self.window_share <= 1:
            raise ValueError("window_share must be between 0 and 1")
        if not 0 <= self.north_share <= 1:
            raise ValueError("north_share must be between 0 and 1")
        if min(self.hours, self.seats, self.cycle_min) <= 0:
            raise ValueError("hours, seats and cycle_min must be above 0")
        if self.train_per_hour < 0:
            raise ValueError("train_per_hour cannot be negative")

    @property
    def bus_per_hour(self) -> float:
        """People one bus carries per hour (counted as full once per round trip)."""
        return self.seats * 60 / self.cycle_min


def load_od(path: str) -> dict[tuple[int, int], float]:
    with open(path, encoding="utf-8") as f:
        return {(int(r["from"]), int(r["to"])): float(r["trips"]) for r in csv.DictReader(f)}


def _clip(x: int, lo: int, hi: int) -> int:
    return max(lo, min(hi, x))


def legs(od, lo: int, hi: int) -> dict[tuple[int, int], float]:
    """Turns every trip into "where to board the bus and where to get off".

    People who arrive by train from further away are let off at the turn-back station (lo or hi),
    so they are counted there and not where they entered.
    """
    if lo >= hi:
        raise ValueError("lo must be below hi")
    out: dict[tuple[int, int], float] = {}
    for (o, d), n in od.items():
        a, b = _clip(o, lo, hi), _clip(d, lo, hi)
        if a != b:
            out[a, b] = out.get((a, b), 0.0) + n
    return out


def hourly_legs(od, lo, hi, a: Assumptions) -> dict[tuple[int, int], float]:
    """People per hour who need a shuttle, adjusted by direction. Smaller numbers = towards Gombak."""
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
    """Buses needed: (min, max).

    min: buses stop everywhere and are full both ways. Looks at the most crowded piece.
    max: every round trip is full only once, each station on its own.
    The truth is somewhere in between.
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
    """Whole buses by proportion, always adding up to buses."""
    total = sum(weights.values())
    if total <= 0:
        raise ValueError("weights must add up to more than 0")
    raw = {s: w / total * buses for s, w in weights.items()}
    out = {s: int(v) for s, v in raw.items()}
    for s in sorted(raw, key=lambda s: (-(raw[s] - out[s]), s))[: buses - sum(out.values())]:
        out[s] += 1
    return out


def split_ours(need: dict[int, float], buses: int, cap: float, floor: int = 1) -> dict[int, int]:
    """Our method: every station with demand gets its minimum first, then each next bus goes where it carries the most extra people."""
    out = {s: 0 for s in need}
    left = buses
    for _ in range(floor):
        for s in sorted(need, key=lambda s: -need[s]):
            if left and need[s] > 0:
                out[s] += 1
                left -= 1
    for _ in range(left):
        rest = {s: max(0.0, need[s] - out[s] * cap) for s in need}
        # On a tie, send it to the station with the most people left
        s = max(need, key=lambda s: (min(cap, rest[s]), rest[s]))
        if rest[s] <= 0:
            break  # Enough. The remaining buses stay in reserve
        out[s] += 1
    return out


def split_fair(need: dict[int, float], buses: int, cap: float, floor: int = 1) -> dict[int, int]:
    """The method in use: carries as many people as split_ours, but shares the wait.

    Every station with demand gets its minimum first. Then each next bus goes where it can be filled best, and among
    equals to the station with the most people per bus already sent. Stations with enough capacity get no more.
    People per bus alone would be simpler, but it sometimes sends a bus for the last few people of a station
    while another station could have filled it, and then more people wait in total.
    """
    out = {s: 0 for s in need}
    left = buses
    for _ in range(floor):
        for s in sorted(need, key=lambda s: -need[s]):
            if left and need[s] > 0:
                out[s] += 1
                left -= 1
    for _ in range(left):
        best, gain, crowd = None, 0.0, 0.0
        for s in need:
            rest = max(0.0, need[s] - out[s] * cap)
            g, c = min(cap, rest), need[s] / max(out[s], 1)
            # A hair of tolerance, so that rounding does not decide between equals
            if g > gain or (g == gain and g > 0 and c > crowd * (1 + 1e-9)):
                best, gain, crowd = s, g, c
        if best is None:
            break  # Enough. The remaining buses stay in reserve
        out[best] += 1
    return out


def left_behind(need, alloc, cap) -> float:
    return sum(max(0.0, need[s] - alloc[s] * cap) for s in need)


def plan(od, entries, lo, hi, buses: int, a: Assumptions = Assumptions(), floor: int = 1) -> dict:
    if buses < 0:
        raise ValueError("buses cannot be negative")
    hl = hourly_legs(od, lo, hi, a)
    need = boardings(hl, lo, hi)
    cap = a.bus_per_hour
    low, high = buses_needed(hl, lo, hi, a)
    ways = {
        "Even split": split_by_weight({s: 1.0 for s in need}, buses),
        "By station entries": split_by_weight({s: entries[s] for s in need}, buses),
        "Our method": split_ours(need, buses, cap, floor),
    }
    return {
        "need": need,
        "need_total": sum(need.values()),
        "buses_needed": (low, high),
        "short": (max(0, low - buses), max(0, high - buses)),
        "plans": {k: {"buses": v, "left": left_behind(need, v, cap)} for k, v in ways.items()},
    }
