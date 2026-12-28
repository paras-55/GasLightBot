import json
from pathlib import Path

import pytest

from defender.fol_engine import Claim, FOLDetective
from engine.map_graph import MAP_GRAPH


def test_same_tick_different_room_claim_is_contradiction():
    detective = FOLDetective()
    detective.sightings.append(("observer", "agent", "Lab", 4))
    detective.add_claim(Claim("agent", "Admin", 4))

    contradictions = detective.forward_chain_contradictions()

    assert len(contradictions) == 1
    assert contradictions[0].elapsed_ticks == 0
    assert contradictions[0].claimed_room == "Admin"
    assert contradictions[0].observed_room == "Lab"
    assert "Immediate contradiction" in contradictions[0].reason


def test_honest_same_room_claim_has_no_contradiction():
    detective = FOLDetective()
    detective.sightings.append(("observer", "agent", "MedBay", 7))
    detective.add_claim(Claim("agent", "MedBay", 7))

    assert detective.forward_chain_contradictions() == []


def test_impossible_travel_claim_is_contradiction():
    detective = FOLDetective()
    detective.sightings.append(("observer", "agent", "Reactor", 2))
    detective.add_claim(Claim("agent", "Cafeteria", 3))

    contradictions = detective.forward_chain_contradictions()

    assert len(contradictions) == 1
    assert contradictions[0].min_travel_cost == 3.0
    assert contradictions[0].elapsed_ticks == 1
    assert "Impossible travel" in contradictions[0].reason


def test_possible_travel_claim_has_no_contradiction():
    detective = FOLDetective()
    detective.sightings.append(("observer", "agent", "Cafeteria", 1))
    detective.add_claim(Claim("agent", "Lab", 3))

    assert detective.forward_chain_contradictions() == []


def test_backward_chaining_returns_weighted_shortest_path():
    detective = FOLDetective()

    proof = detective.backward_chain_reachability("Cafeteria", "Reactor", 3)

    assert proof.is_possible
    assert proof.path == ["Cafeteria", "Admin", "Reactor"]
    assert proof.min_travel_cost == 3.0
    assert proof.elapsed_ticks == 3
    assert "Cafeteria -> Admin -> Reactor" in proof.explanation

    impossible = detective.backward_chain_reachability("Cafeteria", "Reactor", 2)
    assert not impossible.is_possible


def test_ingest_match_log_parses_sample_replay():
    sample_path = Path(__file__).resolve().parents[1] / "logs" / "sample_match_1.json"
    match_data = json.loads(sample_path.read_text(encoding="utf-8"))
    detective = FOLDetective()

    detective.ingest_match_log(match_data)

    expected_sightings = [
        (
            sighting["observer_id"],
            sighting["seen_agent_id"],
            sighting["room"],
            sighting["tick"],
        )
        for tick_record in match_data["ticks"]
        for sighting in tick_record["sightings"]
    ]
    assert detective.sightings == expected_sightings
    assert detective.sightings


def test_forward_chaining_deduplicates_and_sorts_by_claim_tick():
    detective = FOLDetective()
    detective.sightings.extend(
        [
            ("observer", "agent", "Reactor", 10),
            ("observer", "agent", "Reactor", 10),
            ("observer", "agent", "Reactor", 3),
        ]
    )
    detective.add_claim(Claim("agent", "Cafeteria", 11))
    detective.add_claim(Claim("agent", "MedBay", 4))
    detective.add_claim(Claim("agent", "Cafeteria", 11))

    contradictions = detective.forward_chain_contradictions()

    assert [item.tick for item in contradictions] == [4, 11]
    assert len(contradictions) == 2


def test_evaluate_suspects_uses_most_recent_sighting_at_or_before_elimination():
    detective = FOLDetective()
    detective.sightings.extend(
        [
            ("observer-1", "agent", "Cafeteria", 1),
            ("observer-2", "agent", "Lab", 4),
            ("observer-3", "agent", "Admin", 9),
        ]
    )

    results = detective.evaluate_suspects(
        victim_room="Reactor",
        elimination_tick=5,
        alive_agents=["agent", "unseen"],
    )

    assert set(results) == {"agent"}
    assert results["agent"].path == ["Lab", "Reactor"]
    assert results["agent"].elapsed_ticks == 1
    assert not results["agent"].is_possible


def test_invalid_claim_and_negative_elapsed_ticks_are_rejected():
    detective = FOLDetective()

    with pytest.raises(ValueError, match="Unknown claim room"):
        detective.add_claim(Claim("agent", "Unknown", 1))
    with pytest.raises(ValueError, match="non-negative"):
        detective.backward_chain_reachability("Lab", "Admin", -1)


def test_shortest_route_cost_matches_map_edge_weights():
    detective = FOLDetective()
    proof = detective.backward_chain_reachability("Lab", "Reactor", 3)

    expected_cost = sum(
        MAP_GRAPH[left][right] for left, right in zip(proof.path, proof.path[1:])
    )
    assert proof.min_travel_cost == float(expected_cost)
