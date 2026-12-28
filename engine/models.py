"""Structured data models used by the simulation."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal


AgentRole = Literal["Crewmate", "Impostor"]


@dataclass
class Agent:
    agent_id: str
    role: AgentRole
    room: str
    task_room: str | None = None
    alive: bool = True
    kill_cooldown: int = 0


@dataclass
class Sighting:
    tick: int
    observer_id: str
    seen_agent_id: str
    room: str


@dataclass
class MatchEvent:
    tick: int
    event_type: str
    agent_id: str
    room: str
    from_room: str | None = None
    target_agent_id: str | None = None
    task_room: str | None = None


@dataclass
class TickLog:
    tick: int
    sightings: list[Sighting] = field(default_factory=list)
    events: list[MatchEvent] = field(default_factory=list)
