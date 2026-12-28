"""Train and evaluate the Week 3 tabular Q-learning impostor."""

from __future__ import annotations

import argparse
import json
import random
from collections import deque
from pathlib import Path

from attacker.q_impostor import ImpostorTrainingEnv, QLearningImpostor

ROLLING_WINDOW = 250
EVALUATION_EPISODES = 200


def _train(
    episodes: int, seed: int
) -> tuple[QLearningImpostor, list[dict[str, int | float]]]:
    """Train a policy and emit rolling outcome metrics every 250 episodes."""
    if episodes <= 0:
        raise ValueError("episodes must be greater than zero")

    env = ImpostorTrainingEnv()
    learner = QLearningImpostor(seed=seed)
    recent: deque[tuple[float, str, int]] = deque(maxlen=ROLLING_WINDOW)
    metrics: list[dict[str, int | float]] = []

    for episode in range(1, episodes + 1):
        state = env.reset(seed=seed + episode - 1)
        total_reward = 0.0
        length = 0
        outcome = "timeout"
        done = False
        while not done:
            action = learner.select_action(state)
            next_state, reward, done, info = env.step(action)
            learner.update(state, action, reward, next_state, done)
            state = next_state
            total_reward += reward
            length += 1
            if done and isinstance(info.get("outcome"), str):
                outcome = info["outcome"]

        recent.append((total_reward, outcome, length))
        learner.decay_epsilon()
        if episode % ROLLING_WINDOW == 0 or episode == episodes:
            count = len(recent)
            win_rate = sum(result == "impostor_win" for _, result, _ in recent) / count
            catch_rate = sum(result == "caught_by_fol" for _, result, _ in recent) / count
            average_reward = sum(reward for reward, _, _ in recent) / count
            record: dict[str, int | float] = {
                "episode": episode,
                "win_rate": win_rate,
                "catch_rate": catch_rate,
                "avg_reward": average_reward,
                "epsilon": learner.epsilon,
            }
            metrics.append(record)
            print(
                f"Episode {episode:>5} | win rate {win_rate:6.1%} | "
                f"catch rate {catch_rate:6.1%} | avg reward "
                f"{average_reward:7.2f} | epsilon {learner.epsilon:.3f}"
            )

    return learner, metrics


def _evaluate(
    policy: QLearningImpostor | None, episodes: int, base_seed: int
) -> dict[str, float]:
    """Evaluate a greedy learner or random policy on fresh deterministic seeds."""
    env = ImpostorTrainingEnv()
    action_rng = random.Random(base_seed + 1_000_003)
    wins = 0
    caught = 0
    total_reward = 0.0
    total_length = 0

    for episode in range(episodes):
        state = env.reset(seed=base_seed + episode)
        done = False
        episode_reward = 0.0
        episode_length = 0
        outcome = "timeout"
        while not done:
            action = (
                action_rng.randrange(6)
                if policy is None
                else policy.select_action(state, greedy=True)
            )
            state, reward, done, info = env.step(action)
            episode_reward += reward
            episode_length += 1
            if done and isinstance(info.get("outcome"), str):
                outcome = info["outcome"]
        wins += outcome == "impostor_win"
        caught += outcome == "caught_by_fol"
        total_reward += episode_reward
        total_length += episode_length

    return {
        "win_rate": wins / episodes,
        "catch_rate": caught / episodes,
        "avg_reward": total_reward / episodes,
        "avg_episode_length": total_length / episodes,
    }


def _print_comparison(
    random_metrics: dict[str, float], trained_metrics: dict[str, float]
) -> None:
    """Print policy evaluation results in a compact comparison table."""
    headers = ("Policy", "Win Rate %", "Caught-by-FOL %", "Avg Reward", "Avg Length")
    rows = (
        ("Random baseline", random_metrics),
        ("Trained Q-learning", trained_metrics),
    )
    print("\nEvaluation on 200 fresh episodes")
    print(
        f"{headers[0]:<22}{headers[1]:>12}{headers[2]:>19}"
        f"{headers[3]:>13}{headers[4]:>13}"
    )
    print("-" * 79)
    for label, metrics in rows:
        print(
            f"{label:<22}{metrics['win_rate'] * 100:>11.1f}%"
            f"{metrics['catch_rate'] * 100:>18.1f}%"
            f"{metrics['avg_reward']:>13.2f}"
            f"{metrics['avg_episode_length']:>13.1f}"
        )


def run_experiment(episodes: int = 2000, seed: int = 42) -> None:
    """Train the Q-table, evaluate both policies, and write Week 3 artifacts."""
    learner, training_metrics = _train(episodes, seed)
    evaluation_seed = seed + episodes + 10_000
    random_metrics = _evaluate(None, EVALUATION_EPISODES, evaluation_seed)
    trained_metrics = _evaluate(learner, EVALUATION_EPISODES, evaluation_seed)
    _print_comparison(random_metrics, trained_metrics)

    log_dir = Path("logs")
    log_dir.mkdir(parents=True, exist_ok=True)
    policy_path = log_dir / "q_impostor_policy.json"
    learner.save(str(policy_path))
    metrics_path = log_dir / "week3_training_metrics.json"
    payload = {
        "episodes": episodes,
        "seed": seed,
        "rolling_metrics": training_metrics,
        "evaluation": {
            "random_baseline": random_metrics,
            "trained_q_learning": trained_metrics,
        },
    }
    with metrics_path.open("w", encoding="utf-8", newline="\n") as metrics_file:
        json.dump(payload, metrics_file, indent=2)
        metrics_file.write("\n")
    print(f"\nSaved policy: {policy_path}")
    print(f"Saved training metrics: {metrics_path}")


def main() -> None:
    """Parse CLI options and run Week 3 training and evaluation."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=int, default=2000, help="training episodes")
    parser.add_argument("--seed", type=int, default=42, help="base random seed")
    args = parser.parse_args()
    run_experiment(args.episodes, args.seed)


if __name__ == "__main__":
    main()
