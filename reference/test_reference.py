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
    # Gombak 只有一条路出去
    kind, legs = split(net, typical, net.closed([("KJ01", "KJ02")]))
    assert total(kind, typical, "reroute") == 0
    assert set(legs) == {("KJ01", "KJ02"), ("KJ02", "KJ01")}


def test_city_centre_can_use_mrt(net, typical):
    kind, _ = split(net, typical, net.closed([("KJ14", "KJ15")]))
    assert total(kind, typical, "reroute") > 0


def test_nov26_some_go_via_putra_heights(net, typical):
    # 当天官方也建议在 Putra Heights 转线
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
    # 每 10 分钟来 100 人；3 辆巴士第 20 分钟才到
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
    # 没受影响的行程几乎不变；受影响的明显下跌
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
    # 每一步：只要有巴士没派出去，那一步结束时就不能还有人在等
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
