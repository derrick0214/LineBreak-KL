import json
import pytest
from network import Network, boardings, roll, rows, split
from scenarios import SCENARIOS
import dispatch as D


@pytest.fixture(scope="module")
def net():
    return Network()


@pytest.fixture(scope="module")
def typical():
    return [(r["from"], r["to"], float(r["normal"])) for r in rows("od_typical_weekday.csv")]


def total(kind, od, c):
    return sum(n for o, d, n in od if kind[o, d] == c)


def test_every_station_reachable(net):
    dist, _ = net.tree("KJ01")
    assert set(net.gate) == set(dist)


def test_dead_end_has_no_reroute(net, typical):
    # There is only one way out of Gombak
    kind, legs = split(net, typical, net.closed([("KJ01", "KJ02")]))
    assert total(kind, typical, "reroute") == 0
    assert set(legs) == {("KJ01", "KJ02"), ("KJ02", "KJ01")}


def test_city_centre_can_use_mrt(net, typical):
    kind, _ = split(net, typical, net.closed([("KJ14", "KJ15")]))
    assert total(kind, typical, "reroute") > 0


def test_nov26_some_go_via_putra_heights(net, typical):
    # The official advice that day was also to switch at Putra Heights
    kind, _ = split(net, typical, net.closed(SCENARIOS["A"][1]))
    assert kind["KJ36", "SP24"] == "ok"
    assert any(c == "reroute" and (o.startswith("SP") or d.startswith("SP")) for (o, d), c in kind.items())


def test_shared_track_breaks_for_both_lines(net):
    assert len(net.closed([("AG05", "AG06")])) == 2
    assert len(net.closed([("AG12", "AG13")])) == 1
    assert len(net.closed([("SP12", "SP13")])) == 1


def test_unknown_track_rejected(net):
    with pytest.raises(ValueError):
        net.closed([("KJ01", "KJ05")])


def test_no_closure_no_effect(net, typical):
    kind, legs = split(net, typical, set())
    assert set(kind.values()) == {"ok"} and legs == {}


def test_higher_limit_never_needs_more_buses(net, typical):
    c = net.closed(SCENARIOS["D"][1])
    a = [total(split(net, typical, c, m)[0], typical, "bridge") for m in (0, 10, 15, 30)]
    assert a == sorted(a, reverse=True)


def test_train_riders_board_at_turnback(net):
    _, legs = split(net, [("KJ10", "KJ27", 100.0)], net.closed(SCENARIOS["A"][1]))
    assert legs == {("KJ25", "KJ27"): 100.0}


def test_late_buses_do_not_count_early():
    # 100 people every 10 minutes. 3 buses arrive only at minute 20
    assert roll([100, 100, 100], [0, 0, 60]) == [100, 200, 240]
    assert roll([10, 0], [50, 50]) == [0, 0]


def test_expected_file_matches(net):
    gold = json.load(open("expected.json", encoding="utf-8"))
    for k, (_, pairs) in SCENARIOS.items():
        od = [(r["from"], r["to"], float(r["normal"])) for r in rows(f"od_incident_{k}.csv")]
        kind, legs = split(net, od, net.closed(pairs))
        for c, n in gold[k]["normal_trips"].items():
            assert total(kind, od, c) == pytest.approx(n, abs=1)
        assert sum(boardings(legs).values()) == pytest.approx(gold[k]["normal_trips"]["bridge"], abs=1)


def test_real_gates_agree_with_the_split():
    # Unaffected trips barely change. Affected ones drop clearly
    gold = json.load(open("expected.json", encoding="utf-8"))
    for k, g in gold.items():
        c = g["actual_change_percent"]
        assert abs(c["ok"]) < 2 and c["reroute"] < -8 and c["bridge"] < -8, k
    assert gold["D"]["actual_change_percent"]["bridge"] < gold["D"]["actual_change_percent"]["reroute"] - 20


def test_dispatch_uses_every_bus_and_keeps_floor():
    need = {"a": 900.0, "b": 40.0, "c": 300.0}
    out = D.split_ours(need, 6, 116)
    assert sum(out.values()) == 6 and min(out.values()) >= 1


# ---- plan.py ----
import plan as P


@pytest.fixture(scope="module")
def result():
    return P.run()


def test_plan_matches_expected_file(result):
    gold = json.load(open("expected_plan.json", encoding="utf-8"))
    assert json.loads(json.dumps(result)) == gold


@pytest.fixture(scope="module")
def result_backlog():
    return P.run(count_waiting=True)


def test_backlog_plan_matches_expected_file(result_backlog):
    gold = json.load(open("expected_plan_backlog.json", encoding="utf-8"))
    assert json.loads(json.dumps(result_backlog)) == gold


def test_no_bus_idles_while_people_wait(net, monkeypatch):
    # In every step: if a bus was not sent out, nobody may still be waiting at the end of it
    steps = []
    split_ours = D.split_ours

    def record(want, buses, cap, floor=1):
        out = split_ours(want, buses, cap, floor)
        steps.append((buses - sum(out.values()), D.left_behind(want, out, cap)))
        return out

    monkeypatch.setattr(D, "split_ours", record)
    P.run(count_waiting=True)
    assert any(idle for idle, _ in steps)
    assert all(left < 1e-6 for idle, left in steps if idle)


def test_counting_waiting_people_never_leaves_more(result, result_backlog):
    for k in result:
        assert result_backlog[k]["output"]["left_at_end_total"] <= result[k]["output"]["left_at_end_total"], k


def test_shuttle_train_cuts_bus_demand(result):
    o = {k: v["output"] for k, v in result.items()}
    assert o["A_train_472"]["need_total"] < o["A_no_train"]["need_total"] / 2


def test_more_buses_leave_fewer_people(result):
    left = [result[k]["output"]["left_at_end_total"] for k in ("B_6_buses", "B_12_buses_3_late", "B_18_buses")]
    assert left == sorted(left, reverse=True)


def test_slower_round_trip_needs_more_buses(result):
    a, b = (result[k]["output"]["buses_needed"] for k in ("B_18_buses_fast", "B_18_buses_slow"))
    assert b[0] >= a[0] and b[1] >= a[1]


def test_direction_share_keeps_the_total(net):
    od = [(r["from"], r["to"], float(r["normal"])) for r in rows("od_incident_A.csv")]
    _, legs = split(net, od, net.closed(SCENARIOS["A"][1]))
    city = P.city_side(net, legs)
    for s in (0.2, 0.5, 0.8):
        assert sum(P.per_hour(legs, city, 0.1, s).values()) == pytest.approx(sum(legs.values()) * 0.1)


@pytest.fixture(scope="module")
def result_train():
    return P.run(count_waiting=True, train_waiting=True)


def test_train_plan_matches_expected_file(result_train):
    gold = json.load(open("expected_plan_train.json", encoding="utf-8"))
    assert json.loads(json.dumps(result_train)) == gold


def test_train_switch_changes_nothing_without_a_train(result_backlog, result_train):
    for k in result_backlog:
        if "train" not in result_backlog[k]["input"]:
            assert result_train[k]["output"] == result_backlog[k]["output"], k


def test_train_never_leaves_more_waiting(result_backlog, result_train):
    for k in result_backlog:
        assert result_train[k]["output"]["left_at_end_total"] <= result_backlog[k]["output"]["left_at_end_total"], k


def test_no_empty_seats_while_people_wait_for_the_train(monkeypatch):
    # In every step and direction: if people who want the train are left over, some track must be full, and no track may be overloaded
    seen = []
    spare_seats = P.spare_seats

    def record(waiting, new, left, city, g, stations, seats):
        out = spare_seats(waiting, new, left, city, g, stations, seats)
        for c in (True, False):
            ride = [k for k in new if city[k] == c and k[0] in stations and k[1] in stations]
            full = P.peak_load({k: new[k] - left[k] + out.get(k, 0) for k in ride}, g)
            stay = sum(left[k] + waiting[k] - out.get(k, 0) for k in ride)
            assert full <= seats + 1e-6
            assert stay < 1e-6 or full > seats - 1e-6
            seen.append(sum(out.get(k, 0) for k in ride))
        return out

    monkeypatch.setattr(P, "spare_seats", record)
    P.run(count_waiting=True, train_waiting=True)
    assert max(seen) > 10  # People already waiting were really carried


def test_may12_by_hand(net):
    # 12 May has only one segment with one station each way, so it can be done by hand: in 10 minutes trains carry 472 x 10 / 6 people each way
    od = [(r["from"], r["to"], float(r["normal"])) for r in rows("od_incident_C.csv")]
    c = net.closed(SCENARIOS["C"][1])
    _, legs = split(net, od, c)
    hour = {int(r["hour"]): float(r["share_percent"]) / 100 for r in rows("hourly_profile_ktm2025.csv")}
    for minutes in (60, 120, 180, 240):
        wait = 0.0
        for t in range(0, minutes, 10):
            wait = max(0.0, wait + (sum(legs.values()) / 2 * hour[(1114 + t) // 60 % 24] - 4720) / 6)
        got = P.simulate(net, legs, c, 1114, minutes, [(0, 0)], train=(P.KJ(15, 16), 6, 472), count_waiting=True, train_waiting=True)
        assert got["left_at_end_total"] == pytest.approx(2 * wait, abs=0.2)


# ---- the fair rule ----
@pytest.fixture(scope="module")
def result_fair():
    return P.run(count_waiting=True, train_waiting=True, fair=True)


def test_fair_plan_matches_expected_file(result_fair):
    gold = json.load(open("expected_plan_fair.json", encoding="utf-8"))
    assert json.loads(json.dumps(result_fair)) == gold


def test_fair_rule_by_hand():
    # One bus each first. Then a has 900 per bus, c 300, b 40, so a gets the next ones until fewer wait per bus than at c
    need = {"a": 900.0, "b": 40.0, "c": 300.0}
    assert D.split_fair(need, 3, 100) == {"a": 1, "b": 1, "c": 1}
    assert D.split_fair(need, 5, 100) == {"a": 3, "b": 1, "c": 1}
    assert D.split_fair(need, 7, 100) == {"a": 4, "b": 1, "c": 2}  # 900 / 4 is less than 300 / 1
    assert D.split_ours(need, 7, 100) == {"a": 5, "b": 1, "c": 1}  # the old rule keeps feeding a
    # Enough is enough, and the rest stays in reserve
    assert D.split_fair(need, 50, 100) == {"a": 9, "b": 1, "c": 3}
    # Too few for everyone: the busiest first. Nobody waiting: no bus
    assert D.split_fair(need, 1, 100) == {"a": 1, "b": 0, "c": 0}
    assert D.split_fair({"a": 0.0, "b": 5.0}, 3, 100) == {"a": 0, "b": 1}


def test_fair_rule_carries_as_many_as_the_old_one_in_a_step():
    import random

    rnd = random.Random(7)
    for _ in range(3000):
        need = {s: rnd.choice([0, rnd.uniform(1, 60), rnd.uniform(1, 3000)]) for s in "abcdef"}
        buses, cap = rnd.randrange(0, 70), rnd.uniform(30, 250)
        fair, old = D.split_fair(need, buses, cap), D.split_ours(need, buses, cap)
        assert D.left_behind(need, fair, cap) <= D.left_behind(need, old, cap) + 1e-6
        assert sum(fair.values()) == sum(old.values())
        for s in need:  # no bus where there is already enough
            assert fair[s] <= max(1, -(-need[s] // cap)) and (need[s] > 0 or fair[s] == 0)


def test_sharing_the_wait_never_costs_more_people_waiting(net):
    # Every step of many settings, against the old rule. Also counts how often sharing helps the slowest station
    od = {k: [(r["from"], r["to"], float(r["normal"])) for r in rows(f"od_incident_{k}.csv")] for k in "ABCD"}
    kj, faster, slower, fell_back, checked = P.KJ, 0, 0, 0, 0
    for k, start, train in (("A", 480, (kj(25, 28), 12, 472)), ("B", 620, None), ("C", 1114, (kj(15, 16), 6, 472)), ("D", 480, None)):
        closed = net.closed(SCENARIOS[k][1])
        legs = split(net, od[k], closed)[1]
        for city in (0.2, 0.5, 0.8):
            for cycle in (30.0, 70.0):
                for n in (1, 4, 6, 9, 12, 18, 25, 36, 52):
                    kw = dict(train=train, city_share=city, cycle_min=cycle, count_waiting=True, train_waiting=True)
                    args = (net, legs, closed, start, 120, [(n, 0)])
                    _, old, slow_old = P.simulate_with(D.split_ours, *args, **kw)
                    _, new, slow_new = P.simulate_with(D.split_fair, *args, **kw)
                    used = P.simulate(*args, fair=True, **kw)
                    kept = new if used["wait_shared"] else old
                    assert all(a <= b + 1 for a, b in zip(kept, old)), (k, city, cycle, n)
                    checked += 1
                    fell_back += not used["wait_shared"]
                    a, b = (1e9 if x is None else x for x in (used["slowest_station_min"], slow_old))
                    faster += a < b - 1
                    slower += a > b + 1
    assert slower == 0 and faster > checked / 4 and fell_back < checked / 5

