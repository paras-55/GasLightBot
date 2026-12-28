"""Room graph and A* pathfinding for the game map."""

from __future__ import annotations

from heapq import heappop, heappush


MAP_GRAPH: dict[str, dict[str, int]] = {
    "Cafeteria": {"Lab": 2, "Admin": 1},
    "Lab": {"Cafeteria": 2, "Reactor": 3, "MedBay": 1},
    "Admin": {"Cafeteria": 1, "Reactor": 2},
    "Reactor": {"Lab": 3, "Admin": 2, "MedBay": 2},
    "MedBay": {"Lab": 1, "Reactor": 2},
}


def _heuristic(room: str, goal: str) -> int:
    """Return an admissible lower bound based on minimum edge weight and hops."""
    minimum_weight = min(
        weight for neighbors in MAP_GRAPH.values() for weight in neighbors.values()
    )
    distances = {room: 0}
    frontier = [room]
    for current in frontier:
        if current == goal:
            break
        for neighbor in MAP_GRAPH[current]:
            if neighbor not in distances:
                distances[neighbor] = distances[current] + 1
                frontier.append(neighbor)
    return distances[goal] * minimum_weight


def a_star_path(start: str, goal: str) -> list[str]:
    """Find a minimum-cost path between two rooms, including both endpoints."""
    if start not in MAP_GRAPH:
        raise ValueError(f"Unknown start room: {start}")
    if goal not in MAP_GRAPH:
        raise ValueError(f"Unknown goal room: {goal}")
    if start == goal:
        return [start]

    frontier: list[tuple[int, int, str]] = []
    heappush(frontier, (_heuristic(start, goal), 0, start))
    came_from: dict[str, str] = {}
    cost_so_far = {start: 0}

    while frontier:
        _, current_cost, current = heappop(frontier)
        if current_cost != cost_so_far[current]:
            continue
        if current == goal:
            path = [goal]
            while path[-1] != start:
                path.append(came_from[path[-1]])
            return list(reversed(path))

        for neighbor, edge_cost in MAP_GRAPH[current].items():
            new_cost = current_cost + edge_cost
            if new_cost < cost_so_far.get(neighbor, float("inf")):
                cost_so_far[neighbor] = new_cost
                came_from[neighbor] = current
                heappush(
                    frontier,
                    (new_cost + _heuristic(neighbor, goal), new_cost, neighbor),
                )

    return []
