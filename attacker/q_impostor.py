"""A small tabular Q-learning impostor and its training environment."""

from __future__ import annotations

import json
import math
import random
from dataclasses import dataclass, field
from pathlib import Path

from defender.fol_engine import Claim, FOLDetective
from engine.map_graph import MAP_GRAPH, a_star_path
from engine.models import Agent
from engine.simulator import create_agents

State = tuple[int, int, int, int]
ACTION_COUNT = 6
KILL_COOLDOWN_TICKS = 3
ROOMS = tuple(MAP_GRAPH)
ROOM_INDEX = {room: index for index, room in enumerate(ROOMS)}


class ImpostorTrainingEnv:
    """A seeded, discrete-action environment for training the impostor policy."""

    def __init__(self, max_ticks: int = 60) -> None:
        """Create an environment with the requested episode-length limit."""
        if max_ticks <= 0:
            raise ValueError("max_ticks must be greater than zero")
        self.max_ticks = max_ticks
        self.rng = random.Random()
        self.detective = FOLDetective()
        self.agents: list[Agent] = []
        self.crewmates: list[Agent] = []
        self.impostor: Agent | None = None
        self.tick = 0
        self.cooldown_remaining = 0
        self.last_seen_tick: int | None = None
        self.previous_room: str | None = None
        self.done = False
        self._crew_transit: dict[str, tuple[str, int]] = {}

    def reset(self, seed: int | None = None) -> State:
        """Start a fresh match and return its initial four-feature state."""
        self.rng = random.Random(seed)
        self.agents = create_agents(self.rng)
        self.impostor = next(agent for agent in self.agents if agent.role == "Impostor")
        self.crewmates = [agent for agent in self.agents if agent.role == "Crewmate"]
        self.detective = FOLDetective()
        self.tick = 0
        self.cooldown_remaining = 0
        self.last_seen_tick = None
        self.previous_room = None
        self.done = False
        self._crew_transit = {}
        return self._state()

    def step(self, action: int) -> tuple[State, float, bool, dict[str, object]]:
        """Apply one action, update observations and return state, reward, and info."""
        if self.done:
            raise RuntimeError("Cannot step an episode that has already ended")
        if action not in range(ACTION_COUNT):
            raise ValueError(f"Action must be between 0 and {ACTION_COUNT - 1}")
        if self.impostor is None:
            raise RuntimeError("Call reset before stepping the environment")

        self.tick += 1
        reward = -0.1
        cooling_at_start = self.cooldown_remaining > 0
        eliminated_agent: str | None = None
        claim_room: str | None = None
        caught = False

        if action == 1:
            self._move_impostor()
        elif action == 2:
            present = self._crewmates_in_room(self.impostor.room)
            if self.cooldown_remaining == 0 and len(present) == 1:
                victim = present[0]
                victim.alive = False
                eliminated_agent = victim.agent_id
                self._crew_transit.pop(victim.agent_id, None)
                self.cooldown_remaining = KILL_COOLDOWN_TICKS
                reward += 10.0
            else:
                reward -= 2.0
        elif action in (3, 4, 5):
            self._record_sightings(self.tick)
            claim_room = self._claim_room(action)
            self.detective.add_claim(
                Claim(self.impostor.agent_id, claim_room, self.tick)
            )
            contradictions = self.detective.forward_chain_contradictions()
            if contradictions:
                caught = True
                reward -= 15.0
            elif action == 3:
                reward += 0.5
            elif action == 5:
                reward += 2.0
        else:
            self._record_sightings(self.tick)

        self._move_crewmates()
        if cooling_at_start:
            self.cooldown_remaining = max(0, self.cooldown_remaining - 1)

        outcome: str | None = None
        if caught:
            self.done = True
            outcome = "caught_by_fol"
        elif not any(agent.alive for agent in self.crewmates):
            self.done = True
            outcome = "impostor_win"
        elif self.tick >= self.max_ticks:
            self.done = True
            outcome = "timeout"

        info: dict[str, object] = {
            "tick": self.tick,
            "action": action,
            "room": self.impostor.room,
            "witnesses_present": min(2, len(self._crewmates_in_room(self.impostor.room))),
            "eliminated_agent": eliminated_agent,
            "claim_room": claim_room,
            "caught": caught,
            "outcome": outcome,
        }
        return self._state(), reward, self.done, info

    def _state(self) -> State:
        """Encode the current room, witnesses, cooldown, and sighting age."""
        if self.impostor is None:
            raise RuntimeError("Call reset before requesting environment state")
        witnesses = min(2, len(self._crewmates_in_room(self.impostor.room)))
        if self.last_seen_tick is None:
            seen_bucket = 0
        elif self.tick - self.last_seen_tick <= 2:
            seen_bucket = 1
        else:
            seen_bucket = 2
        return (
            ROOM_INDEX[self.impostor.room],
            witnesses,
            int(self.cooldown_remaining == 0),
            seen_bucket,
        )

    def _crewmates_in_room(self, room: str) -> list[Agent]:
        """Return living crewmates currently occupying the given room."""
        return [
            agent
            for agent in self.crewmates
            if agent.alive and agent.room == room
        ]

    def _record_sightings(self, tick: int) -> None:
        """Record each living crewmate who currently shares the impostor's room."""
        if self.impostor is None:
            raise RuntimeError("Call reset before recording sightings")
        witnesses = self._crewmates_in_room(self.impostor.room)
        for witness in witnesses:
            self.detective.sightings.append(
                (witness.agent_id, self.impostor.agent_id, self.impostor.room, tick)
            )
        if witnesses:
            self.last_seen_tick = tick

    def _move_impostor(self) -> None:
        """Move to a random neighboring room while avoiding immediate backtracking."""
        if self.impostor is None:
            raise RuntimeError("Call reset before moving the impostor")
        current_room = self.impostor.room
        neighbors = tuple(MAP_GRAPH[current_room])
        choices = tuple(
            room for room in neighbors if room != self.previous_room
        ) or neighbors
        self.previous_room = current_room
        self.impostor.room = self.rng.choice(choices)

    def _claim_room(self, action: int) -> str:
        """Choose the true, farthest, or random adjacent room for an alibi."""
        if self.impostor is None:
            raise RuntimeError("Call reset before creating an alibi")
        current_room = self.impostor.room
        if action == 3:
            return current_room
        if action == 5:
            return self.rng.choice(tuple(MAP_GRAPH[current_room]))

        candidates = [room for room in ROOMS if room != current_room]
        return max(candidates, key=lambda room: self._travel_cost(current_room, room))

    @staticmethod
    def _travel_cost(start_room: str, goal_room: str) -> int:
        """Return weighted shortest-path cost between two rooms."""
        path = a_star_path(start_room, goal_room)
        return sum(
            MAP_GRAPH[start][goal] for start, goal in zip(path, path[1:])
        )

    def _move_crewmates(self) -> None:
        """Advance crewmates along task routes, respecting weighted edge durations."""
        for crewmate in self.crewmates:
            if not crewmate.alive:
                continue
            if crewmate.task_room is None:
                raise ValueError(f"Crewmate {crewmate.agent_id} has no assigned task")
            if crewmate.room == crewmate.task_room:
                available = [room for room in ROOMS if room != crewmate.room]
                crewmate.task_room = self.rng.choice(available)

            transit = self._crew_transit.get(crewmate.agent_id)
            if transit is None:
                path = a_star_path(crewmate.room, crewmate.task_room)
                next_room = path[1]
                remaining_ticks = MAP_GRAPH[crewmate.room][next_room]
            else:
                next_room, remaining_ticks = transit

            remaining_ticks -= 1
            if remaining_ticks == 0:
                crewmate.room = next_room
                self._crew_transit.pop(crewmate.agent_id, None)
            else:
                self._crew_transit[crewmate.agent_id] = (
                    next_room,
                    remaining_ticks,
                )


@dataclass
class QLearningImpostor:
    """A standard tabular Q-learning agent with epsilon-greedy action selection."""

    alpha: float = 0.1
    gamma: float = 0.95
    epsilon: float = 1.0
    epsilon_min: float = 0.02
    epsilon_decay: float = 0.995
    seed: int | None = None
    q_table: dict[State, list[float]] = field(default_factory=dict)
    _rng: random.Random = field(init=False, repr=False)

    def __post_init__(self) -> None:
        """Initialize the policy RNG and validate learning parameters."""
        if not 0.0 < self.alpha <= 1.0:
            raise ValueError("alpha must be in (0, 1]")
        if not 0.0 <= self.gamma <= 1.0:
            raise ValueError("gamma must be in [0, 1]")
        if not 0.0 <= self.epsilon <= 1.0:
            raise ValueError("epsilon must be in [0, 1]")
        if not 0.0 <= self.epsilon_min <= 1.0:
            raise ValueError("epsilon_min must be in [0, 1]")
        if not 0.0 < self.epsilon_decay <= 1.0:
            raise ValueError("epsilon_decay must be in (0, 1]")
        self._rng = random.Random(self.seed)

    def select_action(self, state: State, greedy: bool = False) -> int:
        """Choose an epsilon-greedy action, or a greedy action when requested."""
        values = self._values(state)
        if not greedy and self._rng.random() < self.epsilon:
            return self._rng.randrange(ACTION_COUNT)
        best_value = max(values)
        return values.index(best_value)

    def update(
        self,
        state: State,
        action: int,
        reward: float,
        next_state: State,
        done: bool,
    ) -> None:
        """Apply the tabular Q-learning update for one environment transition."""
        if action not in range(ACTION_COUNT):
            raise ValueError(f"Action must be between 0 and {ACTION_COUNT - 1}")
        values = self._values(state)
        old_value = values[action]
        future_value = 0.0 if done else max(self._values(next_state))
        target = reward + self.gamma * future_value
        values[action] = old_value + self.alpha * (target - old_value)

    def decay_epsilon(self) -> None:
        """Reduce exploration while respecting the configured minimum."""
        self.epsilon = max(self.epsilon_min, self.epsilon * self.epsilon_decay)

    def save(self, filepath: str) -> None:
        """Serialize learning parameters and the Q-table to a JSON file."""
        output = Path(filepath)
        output.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "alpha": self.alpha,
            "gamma": self.gamma,
            "epsilon": self.epsilon,
            "epsilon_min": self.epsilon_min,
            "epsilon_decay": self.epsilon_decay,
            "seed": self.seed,
            "q_table": [
                {"state": list(state), "values": values}
                for state, values in sorted(self.q_table.items())
            ],
        }
        with output.open("w", encoding="utf-8", newline="\n") as policy_file:
            json.dump(payload, policy_file, indent=2)
            policy_file.write("\n")

    def load(self, filepath: str) -> None:
        """Load learning parameters and Q-values from a JSON policy file."""
        with Path(filepath).open(encoding="utf-8") as policy_file:
            payload = json.load(policy_file)
        if not isinstance(payload, dict):
            raise ValueError("Q-table file must contain a JSON object")
        records = payload.get("q_table")
        if not isinstance(records, list):
            raise ValueError("Q-table file must contain a q_table list")

        loaded_table: dict[State, list[float]] = {}
        for record in records:
            if not isinstance(record, dict):
                raise ValueError("Each Q-table entry must be an object")
            state_data = record.get("state")
            values_data = record.get("values")
            if (
                not isinstance(state_data, list)
                or len(state_data) != 4
                or any(not isinstance(value, int) or isinstance(value, bool) for value in state_data)
                or not isinstance(values_data, list)
                or len(values_data) != ACTION_COUNT
                or any(
                    not isinstance(value, (int, float))
                    or isinstance(value, bool)
                    or not math.isfinite(value)
                    for value in values_data
                )
            ):
                raise ValueError(f"Invalid Q-table entry: {record!r}")
            state: State = tuple(state_data)  # type: ignore[assignment]
            loaded_table[state] = [float(value) for value in values_data]

        for name in ("alpha", "gamma", "epsilon", "epsilon_min", "epsilon_decay"):
            value = payload.get(name)
            if not isinstance(value, (int, float)) or isinstance(value, bool):
                raise ValueError(f"Invalid learning parameter: {name}")
            setattr(self, name, float(value))
        seed = payload.get("seed")
        if seed is not None and (
            not isinstance(seed, int) or isinstance(seed, bool)
        ):
            raise ValueError("Invalid learning parameter: seed")
        self.seed = seed
        self._rng = random.Random(self.seed)
        self.q_table = loaded_table
        self.__post_init__()

    def _values(self, state: State) -> list[float]:
        """Return or initialize the six action values for a state."""
        if not isinstance(state, tuple) or len(state) != 4:
            raise ValueError("state must be a four-element tuple")
        return self.q_table.setdefault(state, [0.0] * ACTION_COUNT)
