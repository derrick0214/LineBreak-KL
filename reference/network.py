"""LineBreak KL: reference calculation for the whole network (F6 + F12).

Used to check the answers of the real version (TypeScript). No AI, same input, same output.
"""
from __future__ import annotations

import csv
import heapq
import math
from collections import defaultdict
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"


def rows(name):
    with open(DATA / name, encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


class Network:
    def __init__(self):
        self.gate = {r["id"]: r["gate_id"] for r in rows("stations.csv")}
        self.name = {r["id"]: r["name"] for r in rows("stations.csv")}
        self.at_gate = defaultdict(list)
        for p, g in self.gate.items():
            self.at_gate[g].append(p)
        self.adj = defaultdict(list)  # platform -> [(platform, minutes, is it a train)]
        self.rail = set()
        for r in rows("edges.csv"):
            self._add(r["from"], r["to"], float(r["minutes"]), True)
            self.rail.add(frozenset((r["from"], r["to"])))
        for r in rows("transfers.csv"):
            self._add(r["from"], r["to"], float(r["minutes_assumed"]), False)

    def _add(self, a, b, m, rail):
        self.adj[a].append((b, m, rail))
        self.adj[b].append((a, m, rail))

    def closed(self, pairs):
        """Turns [(station, station)] into cut tracks. Tracks shared by Ampang and Sri Petaling are cut together."""
        out = set()
        for a, b in pairs:
            if frozenset((a, b)) not in self.rail:
                raise ValueError(f"No track between {a} and {b}")
            same = {self.gate[a], self.gate[b]}
            out.update(e for e in self.rail if {self.gate[p] for p in e} == same)
        return out

    def tree(self, gate, closed=frozenset()):
        """Shortest time from one gate to every platform, and the stop before it."""
        dist, prev, heap = {}, {}, []
        for p in sorted(self.at_gate[gate]):
            dist[p] = 0.0
            heapq.heappush(heap, (0.0, p))
        while heap:
            d, u = heapq.heappop(heap)
            if d > dist[u]:
                continue
            for v, m, rail in self.adj[u]:
                if rail and frozenset((u, v)) in closed:
                    continue
                if d + m < dist.get(v, math.inf) - 1e-9:
                    dist[v], prev[v] = d + m, u
                    heapq.heappush(heap, (d + m, v))
        return dist, prev

    def path(self, tree, gate):
        dist, prev = tree
        ends = [p for p in self.at_gate[gate] if p in dist]
        if not ends:
            return math.inf, []
        p = min(ends, key=lambda q: (dist[q], q))
        out, t = [p], dist[p]
        while p in prev:
            p = prev[p]
            out.append(p)
        return t, out[::-1]


def split(net, od, closed, limit=15.0):
    """Sorts trips into: unaffected, can switch lines, needs a shuttle.

    od: [(from gate, to gate, people)]
    Returns kind[(o, d)] and legs[(board, get off)] = people
    """
    kind, legs = {}, defaultdict(float)
    dests = defaultdict(list)
    for o, d, n in od:
        dests[o].append((d, n))
    for o, items in dests.items():
        base, cut = net.tree(o), net.tree(o, closed)
        for d, n in items:
            t0, p0 = net.path(base, d)
            broken = [i for i in range(len(p0) - 1) if frozenset((p0[i], p0[i + 1])) in closed]
            if not broken:
                kind[o, d] = "ok"
                continue
            t1, _ = net.path(cut, d)
            if t1 - t0 <= limit:
                kind[o, d] = "reroute"
            else:
                kind[o, d] = "bridge"
                legs[net.gate[p0[broken[0]]], net.gate[p0[broken[-1] + 1]]] += n
    return kind, dict(legs)


def boardings(legs):
    out = defaultdict(float)
    for (a, _), n in legs.items():
        out[a] += n
    return dict(out)


def roll(need_per_step, plan_per_step):
    """Rolling backlog. Each step = max(0, backlog before + new arrivals - capacity in place)."""
    left, out = 0.0, []
    for new, cap in zip(need_per_step, plan_per_step):
        left = max(0.0, left + new - cap)
        out.append(left)
    return out
