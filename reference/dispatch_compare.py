"""Compares three ways to dispatch on 8 December (buses only). Single-deckers with 58 people. Round trips of 42, 70 and 95 minutes come from data/bus_drive_times.csv plus boarding time."""
import csv
import json
from collections import defaultdict
import dispatch as D
from network import Network, boardings, rows, split
from scenarios import SCENARIOS

net = Network()
r = rows("od_incident_B.csv")
od = [(x["from"], x["to"], float(x["normal"])) for x in r]
_, legs = split(net, od, net.closed(SCENARIOS["B"][1]))
day = boardings(legs)
hour = {int(x["hour"]): float(x["share_percent"]) / 100 for x in rows("hourly_profile_ktm2025.csv")}
share = sum(hour[h] for h in (11, 12, 13)) / 3
need = {g: n * share for g, n in sorted(day.items())}
ent = defaultdict(float)
for o, _, n in od:
    ent[o] += n
for cyc in (42, 70, 95):
    cap = 58 * 60 / cyc
    print("Round trip", cyc, "minutes, people per hour needing a shuttle", round(sum(need.values())), {net.name[g]: round(n) for g, n in need.items()})
    for b in (6, 12, 18, 24, 30, 36, 42):
        a = [D.split_by_weight({g: 1 for g in need}, b), D.split_by_weight({g: ent[g] for g in need}, b), D.split_ours(need, b, cap)]
        print(b, [round(D.left_behind(need, x, cap)) for x in a], dict(a[2]))
