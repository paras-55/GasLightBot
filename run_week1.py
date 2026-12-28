"""Run deterministic Week 1 simulation benchmarks and save sample replays."""

from __future__ import annotations

import argparse
import json
import random
import time
from dataclasses import asdict
from pathlib import Path

from engine.simulator import create_agents, simulate_tick


def run_benchmark(
    num_matches: int = 100,
    base_seed: int = 0,
    max_ticks: int = 100,
    output_dir: str = "logs",
) -> dict[str, int | float | list[str]]:
    """Run seeded matches, save up to three replays, and return aggregate metrics."""
    if num_matches <= 0:
        raise ValueError("num_matches must be greater than zero")
    if max_ticks < 0:
        raise ValueError("max_ticks must be non-negative")

    total_started = time.perf_counter()
    replay_dir = Path(output_dir)
    replay_dir.mkdir(parents=True, exist_ok=True)

    tick_counts: list[int] = []
    total_eliminations = 0
    total_sightings = 0
    impostor_win_count = 0
    simulation_runtime = 0.0
    saved_replays: list[str] = []

    for match_index in range(num_matches):
        seed = base_seed + match_index
        rng = random.Random(seed)
        agents = create_agents(rng)
        initial_agents = [asdict(agent) for agent in agents]

        simulation_started = time.perf_counter()
        tick_logs = [
            simulate_tick(tick, agents, rng) for tick in range(1, max_ticks + 1)
        ]
        simulation_runtime += time.perf_counter() - simulation_started

        tick_counts.append(len(tick_logs))
        total_eliminations += sum(
            event.event_type == "elimination"
            for tick_log in tick_logs
            for event in tick_log.events
        )
        total_sightings += sum(len(tick_log.sightings) for tick_log in tick_logs)
        living_crewmates = sum(
            agent.alive and agent.role == "Crewmate" for agent in agents
        )
        if living_crewmates <= 1:
            impostor_win_count += 1

        if match_index < 3:
            replay_path = replay_dir / f"sample_match_{match_index + 1}.json"
            replay = {
                "seed": seed,
                "tick_count": len(tick_logs),
                "initial_agents": initial_agents,
                "final_agents": [asdict(agent) for agent in agents],
                "ticks": [
                    {
                        "tick": tick_log.tick,
                        "sightings": [
                            asdict(sighting) for sighting in tick_log.sightings
                        ],
                        "events": [asdict(event) for event in tick_log.events],
                    }
                    for tick_log in tick_logs
                ],
            }
            with replay_path.open("w", encoding="utf-8", newline="\n") as replay_file:
                json.dump(replay, replay_file, indent=2, ensure_ascii=False)
                replay_file.write("\n")
            saved_replays.append(str(replay_path))

    summary: dict[str, int | float | list[str]] = {
        "num_matches": num_matches,
        "avg_ticks": round(sum(tick_counts) / num_matches, 2),
        "min_ticks": min(tick_counts),
        "max_ticks": max(tick_counts),
        "total_eliminations": total_eliminations,
        "avg_eliminations_per_match": round(total_eliminations / num_matches, 2),
        "total_sightings": total_sightings,
        "avg_sightings_per_match": round(total_sightings / num_matches, 2),
        "impostor_win_count": impostor_win_count,
        "sim_runtime_sec": round(simulation_runtime, 4),
        "total_runtime_sec": 0.0,
        "saved_replays": saved_replays,
    }
    summary["total_runtime_sec"] = round(time.perf_counter() - total_started, 4)
    return summary


def print_summary(summary: dict[str, object]) -> None:
    """Print a readable benchmark report and simulation-runtime check."""
    labels = (
        ("Matches", "num_matches"),
        ("Average ticks", "avg_ticks"),
        ("Minimum ticks", "min_ticks"),
        ("Maximum ticks", "max_ticks"),
        ("Total eliminations", "total_eliminations"),
        ("Average eliminations/match", "avg_eliminations_per_match"),
        ("Total sightings", "total_sightings"),
        ("Average sightings/match", "avg_sightings_per_match"),
        ("Impostor wins", "impostor_win_count"),
        ("Simulation runtime (sec)", "sim_runtime_sec"),
        ("Total runtime (sec)", "total_runtime_sec"),
    )
    print("Week 1 Benchmark Summary")
    print("=" * 29)
    for label, key in labels:
        print(f"{label:<30} {summary[key]}")
    print(f"{'Performance check':<30} "
          f"{'PASS' if summary['sim_runtime_sec'] < 1.0 else 'WARN'} "
          f"(simulation runtime < 1.0 sec)")
    print("Saved replays:")
    for replay_path in summary["saved_replays"]:
        print(f"  {replay_path}")


def main() -> None:
    """Parse CLI arguments, run the benchmark, and print its summary."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--matches", type=int, default=100, help="number of matches")
    parser.add_argument("--seed", type=int, default=0, help="base random seed")
    parser.add_argument("--max-ticks", type=int, default=100, help="ticks per match")
    parser.add_argument("--output-dir", default="logs", help="replay output directory")
    args = parser.parse_args()

    summary = run_benchmark(
        num_matches=args.matches,
        base_seed=args.seed,
        max_ticks=args.max_ticks,
        output_dir=args.output_dir,
    )
    print_summary(summary)


if __name__ == "__main__":
    main()
