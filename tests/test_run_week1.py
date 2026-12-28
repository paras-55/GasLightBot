import json

from run_week1 import run_benchmark


def test_run_benchmark_summary_and_sample_replays(tmp_path):
    summary = run_benchmark(
        num_matches=5,
        base_seed=42,
        max_ticks=50,
        output_dir=str(tmp_path),
    )

    expected_keys = {
        "num_matches",
        "avg_ticks",
        "min_ticks",
        "max_ticks",
        "total_eliminations",
        "avg_eliminations_per_match",
        "total_sightings",
        "avg_sightings_per_match",
        "impostor_win_count",
        "sim_runtime_sec",
        "total_runtime_sec",
        "saved_replays",
    }
    assert set(summary) == expected_keys
    assert isinstance(summary["num_matches"], int)
    assert isinstance(summary["avg_ticks"], float)
    assert isinstance(summary["min_ticks"], int)
    assert isinstance(summary["max_ticks"], int)
    assert isinstance(summary["total_eliminations"], int)
    assert isinstance(summary["avg_eliminations_per_match"], float)
    assert isinstance(summary["total_sightings"], int)
    assert isinstance(summary["avg_sightings_per_match"], float)
    assert isinstance(summary["impostor_win_count"], int)
    assert isinstance(summary["sim_runtime_sec"], float)
    assert isinstance(summary["total_runtime_sec"], float)

    for key in expected_keys - {"saved_replays"}:
        assert summary[key] >= 0

    replay_files = sorted(tmp_path.glob("sample_match_*.json"))
    assert len(replay_files) == 3
    assert len(summary["saved_replays"]) == 3
    for replay_file in replay_files:
        replay = json.loads(replay_file.read_text(encoding="utf-8"))
        assert len(replay["ticks"]) == 50
        assert replay["initial_agents"]
        assert replay["final_agents"]


def test_run_benchmark_is_deterministic_for_match_statistics(tmp_path):
    first = run_benchmark(
        num_matches=5,
        base_seed=42,
        max_ticks=50,
        output_dir=str(tmp_path / "first"),
    )
    second = run_benchmark(
        num_matches=5,
        base_seed=42,
        max_ticks=50,
        output_dir=str(tmp_path / "second"),
    )

    assert first["avg_ticks"] == second["avg_ticks"]
    assert first["total_eliminations"] == second["total_eliminations"]
    assert first["total_sightings"] == second["total_sightings"]
