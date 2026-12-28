"""Behavioral defense rules layered on top of the baseline FOL detective."""

from __future__ import annotations

import random
from collections import Counter
from dataclasses import dataclass, field

from attacker.q_impostor import ImpostorTrainingEnv
from defender.fol_engine import Claim, FOLDetective


@dataclass
class BehavioralDefensePatch:
    """Apply alibi-frequency and stale-sighting elimination rules per episode."""

    alibi_ratio_threshold: float = 0.6
    suspicious_claim_minimum: int = 2
    consecutive_claim_threshold: int = 2
    unseen_elimination_threshold: int = 2
    detective: FOLDetective = field(default_factory=FOLDetective, init=False)

    def analyze_episode(self, episode: dict[str, object]) -> dict[str, object]:
        """Replay episode facts through FOL and return baseline/rule decisions."""
        self.detective = FOLDetective()
        for sighting in episode.get("sightings", []):
            if (
                isinstance(sighting, (list, tuple))
                and len(sighting) == 4
                and isinstance(sighting[0], str)
                and isinstance(sighting[1], str)
                and isinstance(sighting[2], str)
                and isinstance(sighting[3], int)
            ):
                self.detective.sightings.append(
                    (sighting[0], sighting[1], sighting[2], sighting[3])
                )

        claims = episode.get("claims", [])
        if not isinstance(claims, list):
            raise ValueError("Episode claims must be a list")
        for claim in claims:
            if not isinstance(claim, dict):
                raise ValueError("Each episode claim must be an object")
            agent_id = claim.get("agent_id")
            room = claim.get("room")
            tick = claim.get("tick")
            if (
                isinstance(agent_id, str)
                and isinstance(room, str)
                and isinstance(tick, int)
            ):
                self.detective.add_claim(Claim(agent_id, room, tick))

        contradictions = self.detective.forward_chain_contradictions()
        baseline_caught = bool(
            episode.get("caught", bool(contradictions))
        )
        reasons: list[str] = []

        suspicious_claims = 0
        longest_streak = 0
        current_streak = 0
        for claim in claims:
            action = claim.get("action")
            verified = bool(claim.get("verified", False))
            suspicious = action == 5 or not verified
            if suspicious:
                suspicious_claims += 1
                current_streak += 1
                longest_streak = max(longest_streak, current_streak)
            else:
                current_streak = 0
        claim_count = len(claims)
        suspicious_ratio = suspicious_claims / max(1, claim_count)
        if (
            suspicious_claims >= self.suspicious_claim_minimum
            and suspicious_ratio >= self.alibi_ratio_threshold
            and longest_streak >= self.consecutive_claim_threshold
        ):
            reasons.append(
                f"Suspicious alibi frequency: {suspicious_ratio:.0%} "
                f"of claims were consecutive adjacent or unverified claims."
            )

        stale_eliminations: Counter[str] = Counter()
        eliminations = episode.get("eliminations", [])
        if not isinstance(eliminations, list):
            raise ValueError("Episode eliminations must be a list")
        for elimination in eliminations:
            if not isinstance(elimination, dict):
                continue
            agent_id = elimination.get("agent_id")
            bucket = elimination.get("last_seen_distance_bucket")
            if isinstance(agent_id, str) and bucket in (0, 2):
                stale_eliminations[agent_id] += 1
        for agent_id, count in stale_eliminations.items():
            if count >= self.unseen_elimination_threshold:
                reasons.append(
                    f"Unseen-elimination proximity: {agent_id} had "
                    f"{count} eliminations with no recent sighting."
                )

        return {
            "baseline_caught": baseline_caught,
            "behavioral_caught": bool(reasons),
            "reasons": reasons,
            "suspicious_claim_ratio": suspicious_ratio,
        }


def _calibrate_alibi_threshold(episodes: list[dict[str, object]]) -> float:
    """Set the rule threshold just above the 95th percentile of safe random runs."""
    safe_ratios = sorted(
        float(episode.get("lie_ratio", 0.0))
        for episode in episodes
        if episode.get("policy_type") == "random"
        and not bool(episode.get("caught", 0))
    )
    if not safe_ratios:
        return 0.6
    percentile_index = min(len(safe_ratios) - 1, int(0.95 * len(safe_ratios)))
    return min(0.9, max(0.5, safe_ratios[percentile_index] + 0.05))


def _honest_control_episodes(count: int) -> list[dict[str, object]]:
    """Create safe-control traces with only supported, truthful alibi claims."""
    controls: list[dict[str, object]] = []
    for index in range(count):
        env = ImpostorTrainingEnv()
        state = env.reset(seed=2_000_000 + index)
        action_rng = random.Random(3_000_000 + index)
        claims: list[dict[str, object]] = []
        sightings: list[tuple[str, str, str, int]] = []
        sighting_count = 0
        done = False
        caught = 0
        while not done:
            action = 3 if state[1] > 0 and action_rng.choice((True, False)) else 0
            state, _, done, info = env.step(action)
            new_sightings = env.detective.sightings[sighting_count:]
            sightings.extend(new_sightings)
            sighting_count = len(env.detective.sightings)
            if action == 3:
                claim_room = info["claim_room"]
                tick = info["tick"]
                agent_id = env.impostor.agent_id if env.impostor else ""
                claims.append(
                    {
                        "agent_id": agent_id,
                        "room": claim_room,
                        "tick": tick,
                        "action": action,
                        "verified": any(
                            seen_id == agent_id
                            and room == claim_room
                            and seen_tick == tick
                            for _, seen_id, room, seen_tick in new_sightings
                        ),
                    }
                )
            if info.get("outcome") == "caught_by_fol":
                caught = 1
        controls.append(
            {
                "policy_type": "honest_control",
                "caught": caught,
                "won": 0,
                "claims": claims,
                "sightings": sightings,
                "eliminations": [],
                "lie_ratio": 0.0,
            }
        )
    return controls


def evaluate_patched_defense(episodes: list[dict[str, object]]) -> dict[str, object]:
    """Compare FOL-only and patched catch/win rates on identical episode records."""
    trained = [
        episode for episode in episodes if episode.get("policy_type") == "trained"
    ]
    if not trained:
        raise ValueError("At least one trained episode is required")

    patch = BehavioralDefensePatch(
        alibi_ratio_threshold=_calibrate_alibi_threshold(episodes)
    )
    decisions = [patch.analyze_episode(episode) for episode in trained]
    baseline_caught = [bool(decision["baseline_caught"]) for decision in decisions]
    patched_caught = [
        base or bool(decision["behavioral_caught"])
        for base, decision in zip(baseline_caught, decisions)
    ]
    wins = [bool(episode.get("won", 0)) for episode in trained]
    safe_controls = _honest_control_episodes(len(trained))
    control_decisions = [patch.analyze_episode(episode) for episode in safe_controls]
    baseline_false_positives = sum(
        bool(decision["baseline_caught"]) for decision in control_decisions
    )
    patched_false_positives = sum(
        bool(decision["baseline_caught"]) or bool(decision["behavioral_caught"])
        for decision in control_decisions
    )
    control_count = len(safe_controls)
    trained_count = len(trained)

    baseline = {
        "impostor_catch_rate_pct": 100.0 * sum(baseline_caught) / trained_count,
        "impostor_win_rate_pct": 100.0 * sum(wins) / trained_count,
        "false_positive_rate_pct": (
            100.0 * baseline_false_positives / control_count
            if control_count
            else 0.0
        ),
    }
    patched = {
        "impostor_catch_rate_pct": 100.0 * sum(patched_caught) / trained_count,
        "impostor_win_rate_pct": (
            100.0
            * sum(won and not caught for won, caught in zip(wins, patched_caught))
            / trained_count
        ),
        "false_positive_rate_pct": (
            100.0 * patched_false_positives / control_count
            if control_count
            else 0.0
        ),
    }
    return {
        "baseline_fol_only": baseline,
        "patched_fol_behavioral_rules": patched,
        "trained_episode_count": trained_count,
        "safe_control_episode_count": control_count,
        "alibi_ratio_threshold": patch.alibi_ratio_threshold,
        "unseen_elimination_threshold": patch.unseen_elimination_threshold,
    }
