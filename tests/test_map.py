import pytest

from engine.map_graph import MAP_GRAPH, a_star_path


def test_map_graph_has_five_rooms_and_undirected_weighted_edges():
    assert set(MAP_GRAPH) == {"Cafeteria", "Lab", "Admin", "Reactor", "MedBay"}
    for room, neighbors in MAP_GRAPH.items():
        for neighbor, weight in neighbors.items():
            assert weight > 0
            assert MAP_GRAPH[neighbor][room] == weight


def test_a_star_returns_lowest_cost_path():
    path = a_star_path("Cafeteria", "MedBay")

    assert path == ["Cafeteria", "Lab", "MedBay"]
    assert sum(MAP_GRAPH[left][right] for left, right in zip(path, path[1:])) == 3


def test_a_star_same_start_and_goal():
    assert a_star_path("Admin", "Admin") == ["Admin"]


@pytest.mark.parametrize(
    ("start", "goal"),
    [("Unknown", "Admin"), ("Admin", "Unknown")],
)
def test_a_star_rejects_unknown_rooms(start, goal):
    with pytest.raises(ValueError, match="Unknown .* room"):
        a_star_path(start, goal)
