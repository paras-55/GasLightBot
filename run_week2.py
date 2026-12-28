"""Evaluate the Week 2 FOL detective engine against a sample match replay."""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

from defender.fol_engine import Claim, FOLDetective
from engine.map_graph import MAP_GRAPH


def _read_match_log(path: Path) -> dict[str, object]:
    """Read one match replay and ensure its top-level value is a JSON object."""
    with path.open(encoding="utf-8") as match_file:
        match_data = json.load(match_file)
    if not isinstance(match_data, dict):
        raise ValueError("Match replay must contain a JSON object")
    return match_data


def _find_first_elimination(match_data: dict[str, object]) -> dict[str, object]:
    """Return the first elimination event in tick order."""
    ticks = match_data.get("ticks")
    if not isinstance(ticks, list):
        raise ValueError("Match replay must contain a ticks list")
    for tick_record in ticks:
        if not isinstance(tick_record, dict):
            continue
        events = tick_record.get("events")
        if not isinstance(events, list):
            continue
        for event in events:
            if (
                isinstance(event, dict)
                and event.get("event_type") == "elimination"
            ):
                return event
    raise ValueError("Match replay contains no elimination event")


def _agent_rooms_by_tick(match_data: dict[str, object]) -> dict[int, dict[str, str]]:
    """Reconstruct each agent's post-movement room from initial state and move events."""
    initial_agents = match_data.get("initial_agents")
    ticks = match_data.get("ticks")
    if not isinstance(initial_agents, list) or not isinstance(ticks, list):
        raise ValueError("Match replay must contain initial_agents and ticks lists")

    rooms: dict[str, str] = {}
    for agent in initial_agents:
        if not isinstance(agent, dict):
            raise ValueError("Each initial agent record must be an object")
        agent_id = agent.get("agent_id")
        room = agent.get("room")
        if not isinstance(agent_id, str) or not isinstance(room, str):
            raise ValueError(f"Invalid initial agent record: {agent!r}")
        rooms[agent_id] = room

    timeline: dict[int, dict[str, str]] = {}
    for tick_record in ticks:
        if not isinstance(tick_record, dict):
            raise ValueError("Each tick record must be an object")
        tick = tick_record.get("tick")
        events = tick_record.get("events")
        if not isinstance(tick, int) or not isinstance(events, list):
            raise ValueError(f"Invalid tick record: {tick_record!r}")
        for event in events:
            if not isinstance(event, dict) or event.get("event_type") != "move":
                continue
            agent_id = event.get("agent_id")
            room = event.get("room")
            if isinstance(agent_id, str) and isinstance(room, str):
                rooms[agent_id] = room
        timeline[tick] = rooms.copy()
    return timeline


def _run_evaluation(log_path: Path) -> None:
    """Print honest-baseline, impostor-liar, and elimination-reachability results."""
    match_data = _read_match_log(log_path)
    sighting_detector = FOLDetective()
    sighting_detector.ingest_match_log(match_data)

    final_agents = match_data.get("final_agents")
    if not isinstance(final_agents, list):
        raise ValueError("Match replay must contain a final_agents list")
    last_tick = match_data.get("tick_count")
    if not isinstance(last_tick, int):
        raise ValueError("Match replay must contain an integer tick_count")

    max_edge_weight = max(
        weight for neighbors in MAP_GRAPH.values() for weight in neighbors.values()
    )
    truth_tick = last_tick + max_edge_weight * (len(MAP_GRAPH) - 1)
    honest_detector = FOLDetective()
    honest_detector.ingest_match_log(match_data)
    for agent in final_agents:
        if not isinstance(agent, dict):
            raise ValueError("Each final agent record must be an object")
        agent_id = agent.get("agent_id")
        room = agent.get("room")
        if not isinstance(agent_id, str) or not isinstance(room, str):
            raise ValueError(f"Invalid final agent record: {agent!r}")
        honest_detector.add_claim(Claim(agent_id, room, truth_tick))
    honest_contradictions = honest_detector.forward_chain_contradictions()
    print("Honest baseline")
    print(
        f"  Truthful final-room claims at tick {truth_tick}: "
        f"{len(honest_contradictions)} contradictions "
        f"({'PASS' if not honest_contradictions else 'FAIL; expected 0'})."
    )
    if honest_contradictions:
        raise AssertionError("Honest baseline produced contradictions")

    timeline = _agent_rooms_by_tick(match_data)
    impostor = next(
        (
            agent
            for agent in final_agents
            if isinstance(agent, dict) and agent.get("role") == "Impostor"
        ),
        None,
    )
    if not isinstance(impostor, dict) or not isinstance(impostor.get("agent_id"), str):
        raise ValueError("Match replay must contain an impostor in final_agents")
    impostor_id = impostor["agent_id"]
    rng = random.Random(2025)
    liar_detector = FOLDetective()
    liar_detector.ingest_match_log(match_data)
    ticks = sorted(timeline)
    if not ticks:
        raise ValueError("Match replay contains no ticks")
    rooms = tuple(MAP_GRAPH)
    for _ in range(10):
        tick = rng.choice(ticks)
        true_room = timeline[tick][impostor_id]
        false_rooms = [room for room in rooms if room != true_room]
        liar_detector.add_claim(
            Claim(impostor_id, rng.choice(false_rooms), tick)
        )
    liar_contradictions = liar_detector.forward_chain_contradictions()
    print("\nDumb random liar test")
    print(
        f"  Impostor false-room claims: 10; contradictions caught: "
        f"{len(liar_contradictions)}."
    )
    for contradiction in liar_contradictions[:2]:
        print(f"  Example: {contradiction.reason}")

    elimination = _find_first_elimination(match_data)
    victim_room = elimination.get("room")
    elimination_tick = elimination.get("tick")
    victim_id = elimination.get("target_agent_id")
    if (
        not isinstance(victim_room, str)
        or not isinstance(elimination_tick, int)
        or not isinstance(victim_id, str)
    ):
        raise ValueError(f"Invalid elimination event: {elimination!r}")
    alive_agents = [
        agent["agent_id"]
        for agent in final_agents
        if isinstance(agent, dict)
        and isinstance(agent.get("agent_id"), str)
        and agent["agent_id"] != victim_id
    ]
    suspect_results = sighting_detector.evaluate_suspects(
        victim_room, elimination_tick, alive_agents
    )
    print("\nBackward-chaining suspect proofs")
    print(f"  Elimination: {victim_room} at tick {elimination_tick}")
    for agent_id in alive_agents:
        result = suspect_results.get(agent_id)
        if result is None:
            print(f"  {agent_id}: no prior sighting; reachability undetermined.")
        else:
            status = "possible" if result.is_possible else "not possible"
            print(f"  {agent_id}: {status}; {result.explanation}")


def main() -> None:
    """Parse the optional replay path and run the Week 2 evaluation."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--log",
        type=Path,
        default=Path("logs") / "sample_match_1.json",
        help="match replay JSON to evaluate",
    )
    args = parser.parse_args()
    _run_evaluation(args.log)


if __name__ == "__main__":
    main()
