"""Run Week 4 policy analytics, defense evaluation, and plot generation."""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

from analytics.episode_analyzer import (
    cluster_strategies,
    collect_policy_episodes,
    train_suspicion_scorer,
)
from defender.patched_defense import evaluate_patched_defense


def _load_json(path: Path) -> dict[str, object]:
    """Load a JSON object from a required Week 3 artifact."""
    with path.open(encoding="utf-8") as input_file:
        payload = json.load(input_file)
    if not isinstance(payload, dict):
        raise ValueError(f"{path} must contain a JSON object")
    return payload


def _plot_learning_curve(
    training_metrics: dict[str, object], output_path: Path
) -> None:
    """Plot rolling impostor win and FOL catch rates over training episodes."""
    rolling = training_metrics.get("rolling_metrics")
    if not isinstance(rolling, list) or not rolling:
        raise ValueError("Week 3 metrics must contain rolling_metrics")
    episodes = [int(record["episode"]) for record in rolling]
    win_rates = [float(record["win_rate"]) * 100.0 for record in rolling]
    catch_rates = [float(record["catch_rate"]) * 100.0 for record in rolling]

    figure, axis = plt.subplots(figsize=(8, 4.8), constrained_layout=True)
    axis.plot(episodes, win_rates, marker="o", linewidth=2, label="Impostor win rate")
    axis.plot(episodes, catch_rates, marker="s", linewidth=2, label="Caught by FOL")
    axis.set(
        title="Q-Learning Impostor Training",
        xlabel="Training episode",
        ylabel="Rolling rate (%)",
        ylim=(0, 100),
    )
    axis.grid(True, alpha=0.25)
    axis.legend(frameon=False)
    figure.savefig(output_path, dpi=180, bbox_inches="tight")
    plt.close(figure)


def _plot_strategy_clusters(
    clustering: dict[str, object], output_path: Path
) -> None:
    """Plot PCA coordinates with K-Means persona labels."""
    coordinates = clustering["pca_coordinates"]
    labels = clustering["kmeans_labels"]
    variance = clustering["pca_explained_variance_ratio"]
    if not isinstance(coordinates, list) or not isinstance(labels, list):
        raise ValueError("Clustering output is missing PCA coordinates or labels")
    if not isinstance(variance, list) or len(variance) != 2:
        raise ValueError("Clustering output must contain two PCA variance ratios")

    figure, axis = plt.subplots(figsize=(7, 5.5), constrained_layout=True)
    palette = plt.get_cmap("tab10")
    cluster_ids = sorted(set(int(label) for label in labels))
    for cluster_id in cluster_ids:
        indices = [index for index, label in enumerate(labels) if label == cluster_id]
        axis.scatter(
            [coordinates[index][0] for index in indices],
            [coordinates[index][1] for index in indices],
            s=42,
            alpha=0.8,
            color=palette(cluster_id % 10),
            edgecolors="white",
            linewidths=0.4,
            label=f"Cluster {cluster_id}",
        )
    axis.set(
        title="Trained Impostor Strategy Personas",
        xlabel=f"PC1 ({float(variance[0]):.1%} explained variance)",
        ylabel=f"PC2 ({float(variance[1]):.1%} explained variance)",
    )
    axis.grid(True, alpha=0.2)
    axis.legend(
        title=(
            f"K-Means cluster\nPC1 {float(variance[0]):.1%}, "
            f"PC2 {float(variance[1]):.1%} variance"
        ),
        frameon=False,
    )
    figure.savefig(output_path, dpi=180, bbox_inches="tight")
    plt.close(figure)


def _plot_defense_comparison(
    defense: dict[str, object], output_path: Path
) -> None:
    """Compare baseline and patched catch/win rates in a grouped bar chart."""
    baseline = defense["baseline_fol_only"]
    patched = defense["patched_fol_behavioral_rules"]
    if not isinstance(baseline, dict) or not isinstance(patched, dict):
        raise ValueError("Defense evaluation must contain baseline and patched rates")

    metrics = ("impostor_catch_rate_pct", "impostor_win_rate_pct")
    labels = ("Catch rate", "Impostor win rate")
    positions = [0, 1]
    width = 0.34
    baseline_values = [float(baseline[name]) for name in metrics]
    patched_values = [float(patched[name]) for name in metrics]

    figure, axis = plt.subplots(figsize=(7, 4.8), constrained_layout=True)
    axis.bar(
        [position - width / 2 for position in positions],
        baseline_values,
        width,
        label="Baseline FOL",
        color="#5B8FF9",
    )
    axis.bar(
        [position + width / 2 for position in positions],
        patched_values,
        width,
        label="Patched defense",
        color="#61DDAA",
    )
    axis.set(
        title="Closed-Loop Defense Effect",
        ylabel="Rate (%)",
        ylim=(0, 100),
        xticks=positions,
        xticklabels=labels,
    )
    axis.grid(axis="y", alpha=0.25)
    axis.legend(frameon=False)
    figure.savefig(output_path, dpi=180, bbox_inches="tight")
    plt.close(figure)


def run_analysis(
    policy_path: Path = Path("logs") / "q_impostor_policy.json",
    training_metrics_path: Path = Path("logs") / "week3_training_metrics.json",
) -> dict[str, object]:
    """Run Week 4 analytics and persist JSON results and three PNG plots."""
    training_metrics = _load_json(training_metrics_path)
    episodes = collect_policy_episodes(
        str(policy_path), num_random=150, num_trained=150, base_seed=1000
    )
    classification = train_suspicion_scorer(episodes, seed=42)
    clustering = cluster_strategies(episodes, seed=42)
    defense = evaluate_patched_defense(episodes)

    log_dir = Path("logs")
    plot_dir = log_dir / "plots"
    plot_dir.mkdir(parents=True, exist_ok=True)
    plot_paths = {
        "learning_curve": plot_dir / "learning_curve.png",
        "strategy_clusters_pca": plot_dir / "strategy_clusters_pca.png",
        "before_after_defense": plot_dir / "before_after_defense.png",
    }
    _plot_learning_curve(training_metrics, plot_paths["learning_curve"])
    _plot_strategy_clusters(clustering, plot_paths["strategy_clusters_pca"])
    _plot_defense_comparison(defense, plot_paths["before_after_defense"])

    policy_counts = Counter(str(episode["policy_type"]) for episode in episodes)
    result: dict[str, object] = {
        "episode_counts": dict(policy_counts),
        "suspicion_scorer": classification,
        "strategy_clustering": clustering,
        "patched_defense": defense,
        "plot_paths": {name: str(path) for name, path in plot_paths.items()},
    }
    results_path = log_dir / "week4_results.json"
    with results_path.open("w", encoding="utf-8", newline="\n") as results_file:
        json.dump(result, results_file, indent=2, ensure_ascii=False)
        results_file.write("\n")

    print("\nWeek 4 Analytics and Closed-Loop Defense")
    print("=" * 76)
    print(
        f"Episodes: {policy_counts['random']} random, "
        f"{policy_counts['trained']} trained"
    )
    print(
        f"Classifier target: {classification['target']} "
        f"(train={classification['train_size']}, test={classification['test_size']})"
    )
    print(
        f"{'Model':<22}{'Accuracy':>11}{'Precision':>12}"
        f"{'Recall':>10}{'F1':>9}{'ROC-AUC':>11}"
    )
    print("-" * 75)
    models = classification["models"]
    if not isinstance(models, dict):
        raise ValueError("Classifier metrics are malformed")
    for model_name, values in models.items():
        print(
            f"{model_name:<22}{values['accuracy']:>11.3f}"
            f"{values['precision']:>12.3f}{values['recall']:>10.3f}"
            f"{values['f1']:>9.3f}{values['roc_auc']:>11.3f}"
        )
    top_weights = classification["top_logistic_feature_weights"]
    print("Top Logistic Regression weights:")
    for item in top_weights[:5]:
        print(f"  {item['feature']:<26} {item['weight']:+.3f}")

    variance = clustering["pca_explained_variance_ratio"]
    print(
        f"Clustering: subset={clustering['policy_subset']}, "
        f"K-Means clusters={clustering['kmeans_cluster_count']}, "
        f"silhouette={clustering['kmeans_silhouette_score']}, "
        f"DBSCAN clusters={clustering['dbscan_cluster_count']}, "
        f"outliers={clustering['dbscan_outlier_count']}"
    )
    print(
        f"PCA explained variance: PC1={float(variance[0]):.1%}, "
        f"PC2={float(variance[1]):.1%}"
    )
    print("Defense rates (%)")
    print(
        f"{'Defense':<30}{'Catch':>10}{'Impostor wins':>17}"
        f"{'False positives':>18}"
    )
    for label, key in (
        ("Baseline FOL Only", "baseline_fol_only"),
        ("Patched FOL + Behavioral", "patched_fol_behavioral_rules"),
    ):
        rates = defense[key]
        print(
            f"{label:<30}{rates['impostor_catch_rate_pct']:>9.1f}%"
            f"{rates['impostor_win_rate_pct']:>16.1f}%"
            f"{rates['false_positive_rate_pct']:>17.1f}%"
        )
    print(
        f"False-positive controls: {defense['safe_control_episode_count']} "
        f"honest, witness-supported control episodes"
    )
    print("Saved files:")
    print(f"  {results_path}")
    for path in plot_paths.values():
        print(f"  {path}")
    return result


def main() -> None:
    """Run the default Week 4 analysis from the saved Week 3 artifacts."""
    run_analysis()


if __name__ == "__main__":
    main()
