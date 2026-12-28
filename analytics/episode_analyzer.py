"""Collect policy episodes and analyze suspicion and strategy clusters."""

from __future__ import annotations

import random
from collections import Counter

import numpy as np
from sklearn.cluster import DBSCAN, KMeans
from sklearn.decomposition import PCA
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
    silhouette_score,
)
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import GaussianNB
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression

from attacker.q_impostor import ImpostorTrainingEnv, QLearningImpostor

BEHAVIOR_FEATURES = (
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
)


def collect_policy_episodes(
    policy_path: str,
    num_random: int = 150,
    num_trained: int = 150,
    base_seed: int = 1000,
) -> list[dict[str, object]]:
    """Collect deterministic random and greedy-policy episode features and traces."""
    if num_random < 0 or num_trained < 0:
        raise ValueError("Episode counts must be non-negative")

    learner = QLearningImpostor()
    learner.load(policy_path)
    episodes: list[dict[str, object]] = []
    count_keys = {
        0: "count_wait",
        1: "count_move",
        2: "count_elim_attempt",
        3: "count_honest_claim",
        4: "count_distant_lie",
        5: "count_adjacent_lie",
    }

    for policy_type, episode_count, seed_offset in (
        ("random", num_random, 0),
        ("trained", num_trained, num_random),
    ):
        for episode_index in range(episode_count):
            episode_seed = base_seed + seed_offset + episode_index
            env = ImpostorTrainingEnv()
            state = env.reset(seed=episode_seed)
            action_rng = random.Random(episode_seed + 1_000_003)
            counts = {name: 0 for name in count_keys.values()}
            eliminations: list[dict[str, object]] = []
            claims: list[dict[str, object]] = []
            sightings: list[tuple[str, str, str, int]] = []
            sighting_count = 0
            total_reward = 0.0
            episode_length = 0
            done = False
            outcome = "timeout"

            while not done:
                previous_state = state
                action = (
                    action_rng.randrange(6)
                    if policy_type == "random"
                    else learner.select_action(state, greedy=True)
                )
                state, reward, done, info = env.step(action)
                counts[count_keys[action]] += 1
                total_reward += reward
                episode_length += 1

                new_sightings = env.detective.sightings[sighting_count:]
                sightings.extend(new_sightings)
                sighting_count = len(env.detective.sightings)

                if action in (3, 4, 5):
                    claim_room = info["claim_room"]
                    tick = info["tick"]
                    assert isinstance(claim_room, str) and isinstance(tick, int)
                    agent_id = env.impostor.agent_id if env.impostor else ""
                    verified = any(
                        seen_id == agent_id and room == claim_room and seen_tick == tick
                        for _, seen_id, room, seen_tick in new_sightings
                    )
                    claims.append(
                        {
                            "agent_id": agent_id,
                            "room": claim_room,
                            "tick": tick,
                            "action": action,
                            "verified": verified,
                        }
                    )

                eliminated_agent = info["eliminated_agent"]
                if isinstance(eliminated_agent, str):
                    eliminations.append(
                        {
                            "agent_id": env.impostor.agent_id if env.impostor else "",
                            "target_agent_id": eliminated_agent,
                            "tick": info["tick"],
                            "last_seen_distance_bucket": previous_state[3],
                        }
                    )
                if done and isinstance(info.get("outcome"), str):
                    outcome = info["outcome"]

            total_claims = (
                counts["count_honest_claim"]
                + counts["count_distant_lie"]
                + counts["count_adjacent_lie"]
            )
            episodes.append(
                {
                    "policy_type": policy_type,
                    "won": int(outcome == "impostor_win"),
                    "caught": int(outcome == "caught_by_fol"),
                    "episode_length": episode_length,
                    "total_reward": float(total_reward),
                    **counts,
                    "elim_success_count": len(eliminations),
                    "lie_ratio": (
                        counts["count_distant_lie"] + counts["count_adjacent_lie"]
                    )
                    / max(1, total_claims),
                    "agent_id": env.impostor.agent_id if env.impostor else "",
                    "sightings": sightings,
                    "claims": claims,
                    "eliminations": eliminations,
                }
            )
    return episodes


def _classification_target(
    episodes: list[dict[str, object]],
) -> tuple[str, list[int], dict[str, int]]:
    """Select the better-balanced usable binary target and encode it as 0/1."""
    candidates: list[tuple[float, str, list[str], dict[str, int]]] = []
    for target_name in ("policy_type", "caught"):
        values = [
            str(episode[target_name]) for episode in episodes
            if target_name in episode
        ]
        counts = Counter(values)
        if len(counts) == 2 and min(counts.values()) >= 5:
            balance = min(counts.values()) / max(counts.values())
            candidates.append((balance, target_name, values, dict(counts)))
    if not candidates:
        raise ValueError(
            "Need at least five examples in each class for policy_type or caught"
        )
    _, target_name, values, counts = max(
        candidates, key=lambda candidate: (candidate[0], candidate[1] == "policy_type")
    )
    classes = sorted(set(values))
    labels = [classes.index(value) for value in values]
    return target_name, labels, counts


def train_suspicion_scorer(
    episodes: list[dict[str, object]], seed: int = 42
) -> dict[str, object]:
    """Train leakage-safe GaussianNB and logistic classifiers on episode features."""
    target_name, labels, target_counts = _classification_target(episodes)
    feature_names = [
        name
        for name in BEHAVIOR_FEATURES
        if not (target_name == "caught" and name == "caught")
    ]
    if any(any(name not in episode for name in feature_names) for episode in episodes):
        raise ValueError("Episode records are missing required numeric features")

    features = np.asarray(
        [[float(episode[name]) for name in feature_names] for episode in episodes],
        dtype=float,
    )
    labels_array = np.asarray(labels, dtype=int)
    x_train, x_test, y_train, y_test = train_test_split(
        features,
        labels_array,
        test_size=0.2,
        random_state=seed,
        stratify=labels_array,
    )
    scaler = StandardScaler()
    x_train_scaled = scaler.fit_transform(x_train)
    x_test_scaled = scaler.transform(x_test)

    models = {
        "GaussianNB": GaussianNB(),
        "LogisticRegression": LogisticRegression(
            max_iter=1000, random_state=seed
        ),
    }
    model_results: dict[str, dict[str, float]] = {}
    logistic_model: LogisticRegression | None = None
    for name, model in models.items():
        model.fit(x_train_scaled, y_train)
        predictions = model.predict(x_test_scaled)
        probabilities = model.predict_proba(x_test_scaled)[:, 1]
        model_results[name] = {
            "accuracy": float(accuracy_score(y_test, predictions)),
            "precision": float(
                precision_score(y_test, predictions, zero_division=0)
            ),
            "recall": float(recall_score(y_test, predictions, zero_division=0)),
            "f1": float(f1_score(y_test, predictions, zero_division=0)),
            "roc_auc": float(roc_auc_score(y_test, probabilities)),
        }
        if name == "LogisticRegression":
            logistic_model = model

    if logistic_model is None:
        raise RuntimeError("Logistic regression model was not trained")
    weights = [
        {"feature": feature, "weight": float(weight)}
        for feature, weight in zip(feature_names, logistic_model.coef_[0])
    ]
    weights.sort(key=lambda item: abs(float(item["weight"])), reverse=True)
    classes = sorted(
        {str(episode[target_name]) for episode in episodes}
    )
    print(
        f"Classification target: {target_name} "
        f"(classes: {', '.join(classes)}; counts: {target_counts})"
    )
    return {
        "target": target_name,
        "target_counts": target_counts,
        "feature_names": feature_names,
        "train_size": int(len(y_train)),
        "test_size": int(len(y_test)),
        "models": model_results,
        "top_logistic_feature_weights": weights[:10],
    }


def _cluster_means(
    labels: np.ndarray, features: np.ndarray, feature_names: list[str]
) -> dict[str, dict[str, float]]:
    """Calculate original-scale feature means for each non-noise cluster."""
    means: dict[str, dict[str, float]] = {}
    for label in sorted(set(int(value) for value in labels) - {-1}):
        members = features[labels == label]
        means[str(label)] = {
            name: float(np.mean(members[:, index]))
            for index, name in enumerate(feature_names)
        }
    return means


def cluster_strategies(
    episodes: list[dict[str, object]], seed: int = 42
) -> dict[str, object]:
    """Scale episode behavior, then compute PCA, K-Means, and DBSCAN summaries."""
    trained = [episode for episode in episodes if episode.get("policy_type") == "trained"]
    selected = trained if len(trained) >= 3 else episodes
    if len(selected) < 3:
        raise ValueError("At least three episode records are needed for clustering")
    feature_names = list(BEHAVIOR_FEATURES)
    if any(any(name not in episode for name in feature_names) for episode in selected):
        raise ValueError("Episode records are missing required numeric features")

    raw_features = np.asarray(
        [[float(episode[name]) for name in feature_names] for episode in selected],
        dtype=float,
    )
    scaled_features = StandardScaler().fit_transform(raw_features)
    pca_model = PCA(n_components=2)
    coordinates = pca_model.fit_transform(scaled_features)
    kmeans_labels = KMeans(
        n_clusters=3, random_state=seed, n_init=10
    ).fit_predict(scaled_features)
    dbscan_labels = DBSCAN(eps=1.5, min_samples=5).fit_predict(scaled_features)
    cluster_count = len(set(int(label) for label in kmeans_labels))
    silhouette = (
        float(silhouette_score(scaled_features, kmeans_labels))
        if 1 < cluster_count < len(selected)
        else None
    )
    dbscan_cluster_count = len(
        set(int(label) for label in dbscan_labels) - {-1}
    )
    return {
        "policy_subset": "trained" if selected is trained else "all",
        "feature_names": feature_names,
        "episode_count": len(selected),
        "pca_coordinates": coordinates.tolist(),
        "pca_explained_variance_ratio": [
            float(value) for value in pca_model.explained_variance_ratio_
        ],
        "kmeans_labels": [int(value) for value in kmeans_labels],
        "kmeans_cluster_count": cluster_count,
        "kmeans_silhouette_score": silhouette,
        "kmeans_cluster_feature_means": _cluster_means(
            kmeans_labels, raw_features, feature_names
        ),
        "dbscan_labels": [int(value) for value in dbscan_labels],
        "dbscan_cluster_count": dbscan_cluster_count,
        "dbscan_outlier_count": int(np.count_nonzero(dbscan_labels == -1)),
        "dbscan_cluster_feature_means": _cluster_means(
            dbscan_labels, raw_features, feature_names
        ),
    }
