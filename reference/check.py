"""Runs the four disruptions and compares them with the real gate counts of the day."""
import json
from network import Network, boardings, rows, split
from scenarios import SCENARIOS

net, gold = Network(), {}
for k, (title, pairs) in SCENARIOS.items():
    r = rows(f"od_incident_{k}.csv")
    od = [(x["from"], x["to"], float(x["normal"])) for x in r]
    kind, legs = split(net, od, net.closed(pairs))
    tot = {c: [0.0, 0.0, 0.0] for c in ("ok", "reroute", "bridge")}
    for x in r:
        c, n = tot[kind[x["from"], x["to"]]], float(x["normal"])
        c[0] += n
        if x["estimated"] == "0":
            c[1] += n
            c[2] += float(x["actual"])
    print("\n", k, title)
    for c, (n, m, a) in tot.items():
        print(f"  {c:8s} normal/day {n:9.0f}  actual change {100*(a-m)/m if m else 0:6.1f}%")
    b = sorted(boardings(legs).items(), key=lambda t: -t[1])[:6]
    s = sum(legs.values())
    print("  board at:", ", ".join(f"{net.name[g]} {100*n/s:.0f}%" for g, n in b))
    gold[k] = {"title": title, "normal_trips": {c: round(v[0]) for c, v in tot.items()},
               "actual_change_percent": {c: round(100 * (v[2] - v[1]) / v[1], 1) if v[1] else None for c, v in tot.items()},
               "board_share_percent": {g: round(100 * n / s, 1) for g, n in b}}
json.dump(gold, open("expected.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
