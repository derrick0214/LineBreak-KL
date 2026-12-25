"""Fair check: only trips on the affected lines, because the other lines were already used to adjust the usual numbers."""
import json
from network import Network, rows, split
from scenarios import SCENARIOS
net, out = Network(), {}
LINE = {"A": ("KJ",), "B": ("KJ",), "C": ("KJ",), "D": ("AG", "SP")}
for k, (title, pairs) in SCENARIOS.items():
    r = [x for x in rows(f"od_incident_{k}.csv") if x["estimated"] == "0" and (x["from"].startswith(LINE[k]) or x["to"].startswith(LINE[k]))]
    kind, _ = split(net, [(x["from"], x["to"], float(x["normal"])) for x in r], net.closed(pairs))
    out[k] = {}
    for c in ("ok", "reroute", "bridge"):
        n = sum(float(x["normal"]) for x in r if kind[x["from"], x["to"]] == c)
        a = sum(float(x["actual"]) for x in r if kind[x["from"], x["to"]] == c)
        out[k][c] = round(100 * (a - n) / n, 1)
    print(k, title, out[k])
json.dump(out, open("fair_check.json", "w"), indent=1)
