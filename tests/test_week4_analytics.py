from pathlib import Path

import pytest

from analytics.episode_analyzer import (
    cluster_strategies,
    collect_policy_episodes,
    train_suspicion_scorer,
)
from defender.patched_defense import (
    BehavioralDefensePatch,
    evaluate_patched_defense,
)

POLICY_PATH = Path(__file__).resolve().parents[1] / "logs" / "q_impostor_policy.json"


@pytest.fixture(scope="module")
def policy_episodes() -> list[dict[str, object]]:
    """Collect a compact but stratifiable sample for analytics tests."""
    return collect_policy_episodes(
        str(POLICY_PATH), num_random=12, num_trained=12, base_seed=8100
    )


def test_collect_policy_episodes_returns_expected_counts_and_features(
    policy_episodes: list[dict[str, object]],
):
    required_features = {
        "policy_type",
        "won",
        "caught",
        "episode_length",
        "total_reward",
        "count_wait",
        "count_move",
        "count_elim_attempt",
        "count_honest_claim",
        "count_distant_lie",
        "count_adjacent_lie",
        "elim_success_count",
        "lie_ratio",
    }

    assert len(policy_episodes) == 24
    assert sum(item["policy_type"] == "random" for item in policy_episodes) == 12
    assert sum(item["policy_type"] == "trained" for item in policy_episodes) == 12
    assert all(required_features <= item.keys() for item in policy_episodes)
    assert all(item["episode_length"] > 0 for item in policy_episodes)


def test_suspicion_scorer_returns_valid_metric_ranges(
    policy_episodes: list[dict[str, object]],
):
    result = train_suspicion_scorer(policy_episodes, seed=5)

    assert result["target"] in {"policy_type", "caught"}
    assert set(result["models"]) == {"GaussianNB", "LogisticRegression"}
    for metrics in result["models"].values():
        for name in ("accuracy", "precision", "recall", "f1", "roc_auc"):
            assert 0.0 <= metrics[name] <= 1.0
    assert result["top_logistic_feature_weights"]


def test_strategy_clustering_returns_matching_result_lengths(
    policy_episodes: list[dict[str, object]],
):
    result = cluster_strategies(policy_episodes, seed=7)
    episode_count = result["episode_count"]

    assert len(result["pca_coordinates"]) == episode_count
    assert all(len(coordinate) == 2 for coordinate in result["pca_coordinates"])
    assert len(result["kmeans_labels"]) == episode_count
    assert len(result["dbscan_labels"]) == episode_count
    assert len(result["pca_explained_variance_ratio"]) == 2


def test_patched_defense_returns_valid_before_after_rates(
    policy_episodes: list[dict[str, object]],
):
    result = evaluate_patched_defense(policy_episodes)

    assert result["trained_episode_count"] == 12
    assert result["safe_control_episode_count"] >= 0
    for defense_name in ("baseline_fol_only", "patched_fol_behavioral_rules"):
        metrics = result[defense_name]
        for name in (
            "impostor_catch_rate_pct",
            "impostor_win_rate_pct",
            "false_positive_rate_pct",
        ):
            assert 0.0 <= metrics[name] <= 100.0
    assert (
        result["patched_fol_behavioral_rules"]["impostor_catch_rate_pct"]
        >= result["baseline_fol_only"]["impostor_catch_rate_pct"]
    )
    assert result["safe_control_episode_count"] == result["trained_episode_count"]


def test_behavioral_patch_flags_consecutive_lies_and_stale_kills():
    patch = BehavioralDefensePatch(alibi_ratio_threshold=0.5)
    episode = {
        "caught": 0,
        "claims": [
            {"agent_id": "impostor", "room": "Lab", "tick": 2, "action": 5, "verified": False},
            {"agent_id": "impostor", "room": "Admin", "tick": 3, "action": 5, "verified": False},
        ],
        "sightings": [],
        "eliminations": [
            {"agent_id": "impostor", "last_seen_distance_bucket": 2},
            {"agent_id": "impostor", "last_seen_distance_bucket": 0},
        ],
    }

    result = patch.analyze_episode(episode)

    assert result["behavioral_caught"]
    assert len(result["reasons"]) == 2
