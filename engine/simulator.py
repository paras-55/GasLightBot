"""Tick-based social deduction simulation and JSON match export."""

from __future__ import annotations

import json
import random
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

from engine.map_graph import MAP_GRAPH, a_star_path
from engine.models import Agent, MatchEvent, Sighting, TickLog

KILL_COOLDOWN_TICKS = 3
CREWMATE_COUNT = 4
AGENT_COUNT = CREWMATE_COUNT + 1
ROOMS = tuple(MAP_GRAPH)


def _new_task(room: str, rng: random.Random) -> str:
    available_rooms = [candidate for candidate in ROOMS if candidate != room]
    return rng.choice(available_rooms)


def create_agents(rng: random.Random) -> list[Agent]:
    """Create four crewmates and one randomly selected impostor."""
    impostor_index = rng.randrange(AGENT_COUNT)
    agents: list[Agent] = []
    for index in range(AGENT_COUNT):
        room = rng.choice(ROOMS)
        role = "Impostor" if index == impostor_index else "Crewmate"
        agents.append(
            Agent(
                agent_id=f"Agent-{index + 1}",
                role=role,
                room=room,
                task_room=_new_task(room, rng) if role == "Crewmate" else None,
            )
        )
    return agents


def simulate_tick(tick: int, agents: list[Agent], rng: random.Random) -> TickLog:
    """Move living agents, record co-location sightings, then resolve an elimination."""
    log = TickLog(tick=tick)
    living_crewmates = [
        agent for agent in agents if agent.alive and agent.role == "Crewmate"
    ]
    impostor = next(
        agent for agent in agents if agent.alive and agent.role == "Impostor"
    )

    for crewmate in living_crewmates:
        if crewmate.task_room is None:
            raise ValueError(f"Crewmate {crewmate.agent_id} has no assigned task")

        if crewmate.room == crewmate.task_room:
            completed_room = crewmate.task_room
        else:
            path = a_star_path(crewmate.room, crewmate.task_room)
            next_room = path[1]
            previous_room = crewmate.room
            crewmate.room = next_room
            log.events.append(
                MatchEvent(
                    tick=tick,
                    event_type="move",
                    agent_id=crewmate.agent_id,
                    room=next_room,
                    from_room=previous_room,
                )
            )
            completed_room = next_room if next_room == crewmate.task_room else None

        if completed_room is not None:
            log.events.append(
                MatchEvent(
                    tick=tick,
                    event_type="task_completed",
                    agent_id=crewmate.agent_id,
                    room=completed_room,
                    task_room=completed_room,
                )
            )
            crewmate.task_room = _new_task(crewmate.room, rng)
            log.events.append(
                MatchEvent(
                    tick=tick,
                    event_type="task_assigned",
                    agent_id=crewmate.agent_id,
                    room=crewmate.room,
                    task_room=crewmate.task_room,
                )
            )

    if impostor.kill_cooldown > 0:
        impostor.kill_cooldown -= 1
    previous_room = impostor.room
    impostor.room = rng.choice(tuple(MAP_GRAPH[impostor.room]))
    log.events.append(
        MatchEvent(
            tick=tick,
            event_type="move",
            agent_id=impostor.agent_id,
            room=impostor.room,
            from_room=previous_room,
        )
    )

    occupants: dict[str, list[Agent]] = {}
    for agent in agents:
        if agent.alive:
            occupants.setdefault(agent.room, []).append(agent)
    for room, room_agents in occupants.items():
        for observer in room_agents:
            for seen_agent in room_agents:
                if observer.agent_id != seen_agent.agent_id:
                    log.sightings.append(
                        Sighting(
                            tick=tick,
                            observer_id=observer.agent_id,
                            seen_agent_id=seen_agent.agent_id,
                            room=room,
                        )
                    )

    if impostor.kill_cooldown == 0:
        crewmates_in_room = [
            agent
            for agent in occupants.get(impostor.room, [])
            if agent.role == "Crewmate"
        ]
        if len(crewmates_in_room) == 1:
            victim = crewmates_in_room[0]
            victim.alive = False
            log.events.append(
                MatchEvent(
                    tick=tick,
                    event_type="elimination",
                    agent_id=impostor.agent_id,
                    room=impostor.room,
                    target_agent_id=victim.agent_id,
                )
            )
            impostor.kill_cooldown = KILL_COOLDOWN_TICKS

    return log


def run_simulation(
    tick_count: int = 100,
    *,
    seed: int | None = None,
    output_path: str | Path | None = None,
) -> Path:
    """Run a match and export initial/final agent states and tick logs as JSON."""
    if tick_count < 0:
        raise ValueError("tick_count must be non-negative")

    rng = random.Random(seed)
    agents = create_agents(rng)
    initial_agents = [asdict(agent) for agent in agents]
    tick_logs = [simulate_tick(tick, agents, rng) for tick in range(1, tick_count + 1)]

    if output_path is None:
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        output = Path("logs") / f"match_{timestamp}.json"
    else:
        output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)

    match = {
        "seed": seed,
        "tick_count": tick_count,
        "initial_agents": initial_agents,
        "final_agents": [asdict(agent) for agent in agents],
        "ticks": [
            {
                "tick": tick_log.tick,
                "sightings": [asdict(sighting) for sighting in tick_log.sightings],
                "events": [asdict(event) for event in tick_log.events],
            }
            for tick_log in tick_logs
        ],
    }
    with output.open("w", encoding="utf-8", newline="\n") as match_file:
        json.dump(match, match_file, indent=2, ensure_ascii=False)
        match_file.write("\n")
    return output
