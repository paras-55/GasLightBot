import json
import random

import pytest

from engine.map_graph import MAP_GRAPH
from engine.models import Agent
from engine.simulator import (
    CREWMATE_COUNT,
    KILL_COOLDOWN_TICKS,
    create_agents,
    run_simulation,
    simulate_tick,
)


def test_create_agents_assigns_four_crewmates_and_one_random_impostor():
    agents = create_agents(random.Random(12))

    assert len(agents) == 5
    assert sum(agent.role == "Crewmate" for agent in agents) == CREWMATE_COUNT
    assert sum(agent.role == "Impostor" for agent in agents) == 1
    assert all(agent.room in MAP_GRAPH for agent in agents)
    assert all(
        agent.task_room in MAP_GRAPH
        for agent in agents
        if agent.role == "Crewmate"
    )


class FirstChoiceRandom:
    def choice(self, values):
        return values[0]


def test_tick_moves_agents_records_sightings_and_eliminates_lone_crewmate():
    agents = [
        Agent("impostor", "Impostor", "Cafeteria"),
        Agent("crew-1", "Crewmate", "Reactor", task_room="Lab"),
        Agent("crew-2", "Crewmate", "Cafeteria", task_room="Admin"),
        Agent("crew-3", "Crewmate", "Cafeteria", task_room="Admin"),
        Agent("crew-4", "Crewmate", "Lab", task_room="Cafeteria"),
    ]

    log = simulate_tick(1, agents, FirstChoiceRandom())

    assert any(
        sighting.observer_id == "impostor"
        and sighting.seen_agent_id == "crew-1"
        and sighting.room == "Lab"
        for sighting in log.sightings
    )
    assert any(event.event_type == "move" for event in log.events)
    assert any(
        event.event_type == "elimination"
        and event.target_agent_id == "crew-1"
        for event in log.events
    )
    assert not next(agent for agent in agents if agent.agent_id == "crew-1").alive
    assert agents[0].kill_cooldown == KILL_COOLDOWN_TICKS


def test_tick_cooldown_prevents_elimination():
    agents = [
        Agent("impostor", "Impostor", "Cafeteria", kill_cooldown=2),
        Agent("crew-1", "Crewmate", "Reactor", task_room="Lab"),
        Agent("crew-2", "Crewmate", "Cafeteria", task_room="Admin"),
        Agent("crew-3", "Crewmate", "Cafeteria", task_room="Admin"),
        Agent("crew-4", "Crewmate", "Lab", task_room="Cafeteria"),
    ]

    log = simulate_tick(1, agents, FirstChoiceRandom())

    assert all(event.event_type != "elimination" for event in log.events)
    assert agents[0].kill_cooldown == 1


def test_run_simulation_exports_complete_json(tmp_path):
    output = tmp_path / "logs" / "match.json"

    result_path = run_simulation(tick_count=4, seed=7, output_path=output)

    match = json.loads(result_path.read_text(encoding="utf-8"))
    assert match["seed"] == 7
    assert match["tick_count"] == 4
    assert len(match["initial_agents"]) == len(match["final_agents"]) == 5
    assert len(match["ticks"]) == 4
    assert [tick["tick"] for tick in match["ticks"]] == [1, 2, 3, 4]
    assert all("sightings" in tick and "events" in tick for tick in match["ticks"])


def test_run_simulation_rejects_negative_tick_count(tmp_path):
    with pytest.raises(ValueError, match="non-negative"):
        run_simulation(tick_count=-1, output_path=tmp_path / "match.json")
