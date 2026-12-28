"""First-order-logic-inspired reachability proofs and alibi checking."""

from __future__ import annotations

from dataclasses import dataclass

from engine.map_graph import MAP_GRAPH, a_star_path


@dataclass
class Claim:
    """An agent's statement that they occupied a room at a particular tick."""

    agent_id: str
    room: str
    tick: int


@dataclass
class ProofResult:
    """An auditable result for a room-to-room reachability query."""

    is_possible: bool
    min_travel_cost: float
    elapsed_ticks: int
    path: list[str]
    explanation: str


@dataclass
class Contradiction:
    """An alibi claim that conflicts with a recorded observation."""

    agent_id: str
    tick: int
    claimed_room: str
    observed_room: str
    observer_id: str
    min_travel_cost: float
    elapsed_ticks: int
    reason: str


class FOLDetective:
    """Store match facts and reason about alibis using weighted map routes."""

    def __init__(self) -> None:
        """Initialize an empty knowledge base."""
        self.sightings: list[tuple[str, str, str, int]] = []
        self.claims: list[Claim] = []

    def ingest_match_log(self, match_data: dict[str, object]) -> None:
        """Load all `(observer, observed, room, tick)` facts from a match replay."""
        raw_ticks = match_data.get("ticks")
        if not isinstance(raw_ticks, list):
            raise ValueError("Match log must contain a ticks list")

        parsed_sightings: list[tuple[str, str, str, int]] = []
        for tick_record in raw_ticks:
            if not isinstance(tick_record, dict):
                raise ValueError("Each tick record must be an object")
            raw_sightings = tick_record.get("sightings")
            if not isinstance(raw_sightings, list):
                raise ValueError("Each tick record must contain a sightings list")

            for sighting in raw_sightings:
                if not isinstance(sighting, dict):
                    raise ValueError("Each sighting must be an object")
                observer_id = sighting.get("observer_id")
                observed_id = sighting.get("seen_agent_id")
                room = sighting.get("room")
                tick = sighting.get("tick")
                if (
                    not isinstance(observer_id, str)
                    or not isinstance(observed_id, str)
                    or not isinstance(room, str)
                    or room not in MAP_GRAPH
                    or not isinstance(tick, int)
                    or isinstance(tick, bool)
                    or tick < 0
                ):
                    raise ValueError(f"Invalid sighting record: {sighting!r}")
                parsed_sightings.append((observer_id, observed_id, room, tick))

        self.sightings.extend(parsed_sightings)

    def add_claim(self, claim: Claim) -> None:
        """Add a validated alibi claim to the knowledge base."""
        if claim.room not in MAP_GRAPH:
            raise ValueError(f"Unknown claim room: {claim.room}")
        if claim.tick < 0:
            raise ValueError("Claim tick must be non-negative")
        self.claims.append(claim)

    def backward_chain_reachability(
        self, start_room: str, goal_room: str, elapsed_ticks: int
    ) -> ProofResult:
        """Check whether the weighted shortest route fits within elapsed ticks."""
        if elapsed_ticks < 0:
            raise ValueError("elapsed_ticks must be non-negative")

        path = a_star_path(start_room, goal_room)
        min_travel_cost = float(
            sum(
                MAP_GRAPH[source][destination]
                for source, destination in zip(path, path[1:])
            )
        )
        is_possible = min_travel_cost <= elapsed_ticks
        route = " -> ".join(path)
        if is_possible:
            explanation = (
                f"Possible via {route}: minimum travel cost "
                f"{min_travel_cost:g} fits within {elapsed_ticks} elapsed ticks."
            )
        else:
            explanation = (
                f"Impossible via {route}: minimum travel cost "
                f"{min_travel_cost:g} exceeds {elapsed_ticks} elapsed ticks."
            )
        return ProofResult(
            is_possible=is_possible,
            min_travel_cost=min_travel_cost,
            elapsed_ticks=elapsed_ticks,
            path=path,
            explanation=explanation,
        )

    def forward_chain_contradictions(self) -> list[Contradiction]:
        """Compare each claim to all sightings of that agent and deduplicate results."""
        contradictions: dict[
            tuple[str, int, str, str, str, float, int, str], Contradiction
        ] = {}

        for claim in self.claims:
            for observer_id, observed_id, observed_room, sighting_tick in self.sightings:
                if observed_id != claim.agent_id:
                    continue

                elapsed_ticks = abs(claim.tick - sighting_tick)
                if elapsed_ticks == 0:
                    if claim.room == observed_room:
                        continue
                    proof = self.backward_chain_reachability(
                        observed_room, claim.room, elapsed_ticks
                    )
                    reason = (
                        f"Immediate contradiction: {claim.agent_id} claimed "
                        f"{claim.room} at tick {claim.tick} but was seen in "
                        f"{observed_room} in the same tick. {proof.explanation}"
                    )
                else:
                    if sighting_tick < claim.tick:
                        start_room, goal_room = observed_room, claim.room
                    else:
                        start_room, goal_room = claim.room, observed_room
                    proof = self.backward_chain_reachability(
                        start_room, goal_room, elapsed_ticks
                    )
                    if proof.is_possible:
                        continue
                    reason = (
                        f"Impossible travel: {claim.agent_id} claimed {claim.room} "
                        f"at tick {claim.tick} but was seen in {observed_room} "
                        f"at tick {sighting_tick}. {proof.explanation}"
                    )

                contradiction = Contradiction(
                    agent_id=claim.agent_id,
                    tick=claim.tick,
                    claimed_room=claim.room,
                    observed_room=observed_room,
                    observer_id=observer_id,
                    min_travel_cost=proof.min_travel_cost,
                    elapsed_ticks=elapsed_ticks,
                    reason=reason,
                )
                key = (
                    contradiction.agent_id,
                    contradiction.tick,
                    contradiction.claimed_room,
                    contradiction.observed_room,
                    contradiction.observer_id,
                    contradiction.min_travel_cost,
                    contradiction.elapsed_ticks,
                    contradiction.reason,
                )
                contradictions[key] = contradiction

        return sorted(
            contradictions.values(),
            key=lambda item: (
                item.tick,
                item.agent_id,
                item.claimed_room,
                item.observed_room,
                item.observer_id,
            ),
        )

    def evaluate_suspects(
        self, victim_room: str, elimination_tick: int, alive_agents: list[str]
    ) -> dict[str, ProofResult]:
        """Prove reachability to the elimination room from each agent's latest sighting."""
        if elimination_tick < 0:
            raise ValueError("elimination_tick must be non-negative")

        results: dict[str, ProofResult] = {}
        for agent_id in alive_agents:
            prior_sightings = [
                sighting
                for sighting in self.sightings
                if sighting[1] == agent_id and sighting[3] <= elimination_tick
            ]
            if not prior_sightings:
                continue
            _, _, start_room, sighting_tick = max(
                prior_sightings, key=lambda sighting: sighting[3]
            )
            results[agent_id] = self.backward_chain_reachability(
                start_room, victim_room, elimination_tick - sighting_tick
            )
        return results
