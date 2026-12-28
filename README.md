# GasLightBot — Adversarial RL vs. First-Order Logic Social-Deduction Arena

An inspectable social-deduction sandbox where a Q-learning impostor probes a rule-based detective—and a behavioral defense learns to close the gap.

[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![pytest](https://img.shields.io/badge/tests-pytest-0A9EDC?logo=pytest&logoColor=white)](https://pytest.org/)
[![React + TypeScript](https://img.shields.io/badge/React-TypeScript-3178C6?logo=typescript&logoColor=white)](https://react.dev/)
[![Vite](https://img.shields.io/badge/build-Vite-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Vercel](https://img.shields.io/badge/deploy-Vercel-black?logo=vercel&logoColor=white)](https://vercel.com/)

**Live demo:** [gaslightbot.vercel.app](https://gaslightbot.vercel.app/)

## Why This Exists

GasLightBot treats its impostor as an adaptive red team probing a detector, much like cybersecurity adversaries test defenses or fraudsters probe transaction rules. The detective reasons over sightings and travel constraints, while the attacker learns which actions evade those checks. This creates a small, inspectable testbed for AI safety questions: what a system catches, what it misses, and how a defense patch changes both detection and false-positive rates.

## Key Results

### Week 1 — Simulation throughput

Default benchmark: 100 seeded matches × 100 ticks per match. Runtime measures the simulation loops separately from replay file I/O.

| Matches | Ticks / match | Simulation runtime | Total runtime | Eliminations | Impostor wins |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 100 | 0.0515 s | 0.0616 s | 400 | 100 |

Runtime is a local measurement and will vary by machine.

### Week 3 — Random baseline vs. trained Q-learning

The recorded evaluation uses 200 fresh episodes per policy after 2,000 training episodes.

| Policy | Impostor win rate | Caught by FOL | Average reward | Average episode length |
| --- | ---: | ---: | ---: | ---: |
| Random baseline | 0.0% | 100.0% | -12.92 | 4.61 ticks |
| Trained Q-learning | 99.5% | 0.0% | 64.05 | 25.71 ticks |

### Week 4 — Baseline vs. patched defense

| Defense | Impostor catch rate | Impostor win rate | False-positive rate |
| --- | ---: | ---: | ---: |
| Baseline FOL only | 0.0% | 99.3% | 0.0% |
| FOL + behavioral rules | 98.7% | 1.3% | 0.0% |

The patch was evaluated on the same 150 trained-policy episodes; false positives were measured on 150 witness-supported honest-control episodes.

### Week 4 — Analytics

The scorer distinguishes random from trained policy episodes using 300 generated episodes and a stratified 80/20 train/test split. The scaler is fitted on the training split only.

| Analysis | Result |
| --- | --- |
| Gaussian Naive Bayes | Accuracy 1.000 · Precision 1.000 · Recall 1.000 · F1 1.000 · ROC-AUC 1.000 |
| Logistic Regression | Accuracy 1.000 · Precision 1.000 · Recall 1.000 · F1 1.000 · ROC-AUC 1.000 |
| K-Means | 3 clusters · silhouette score 0.396 |
| PCA | PC1 33.0% · PC2 25.9% explained variance |
| DBSCAN | 3 clusters · 22 outliers |

These scores describe this deterministic synthetic benchmark, not generalization to real agents or real-world data.

## Visual Results

### Learning progress

![Q-Learning Training Curve](logs/plots/learning_curve.png)

### Learned strategy personas

![Strategy Clusters PCA](logs/plots/strategy_clusters_pca.png)

### Closed-loop defense effect

![Before vs After Defense Patch](logs/plots/before_after_defense.png)

## Architecture & Syllabus Mapping

| AI/ML pillar | Implementation | Repository files |
| --- | --- | --- |
| Search and pathfinding | Weighted five-room graph and A* routing | `engine/map_graph.py`, `engine/simulator.py` |
| First-order logic | Reachability proofs, alibi contradictions, behavioral defense rules | `defender/fol_engine.py`, `defender/patched_defense.py` |
| Supervised learning | GaussianNB and Logistic Regression suspicion scoring | `analytics/episode_analyzer.py`, `run_week4.py` |
| Unsupervised learning | K-Means, DBSCAN, and PCA strategy analysis | `analytics/episode_analyzer.py`, `run_week4.py` |
| Reinforcement learning | Tabular Q-learning impostor and seeded training/evaluation | `attacker/q_impostor.py`, `run_week3.py` |

The static React spectator app brings the match replays and analytics together in `web/`.

## Repository Structure

```text
.
├── .gitignore
├── .github/
│   └── copilot-instructions.md
├── analytics/
│   ├── __init__.py
│   └── episode_analyzer.py
├── attacker/
│   ├── __init__.py
│   └── q_impostor.py
├── defender/
│   ├── __init__.py
│   ├── fol_engine.py
│   └── patched_defense.py
├── engine/
│   ├── __init__.py
│   ├── map_graph.py
│   ├── models.py
│   └── simulator.py
├── logs/
│   ├── match.json
│   ├── sample_match_1.json
│   ├── sample_match_2.json
│   ├── sample_match_3.json
│   ├── q_impostor_policy.json
│   ├── week3_training_metrics.json
│   ├── week4_results.json
│   └── plots/
│       ├── learning_curve.png
│       ├── strategy_clusters_pca.png
│       └── before_after_defense.png
├── tests/
│   ├── test_fol_engine.py
│   ├── test_map.py
│   ├── test_rl_agent.py
│   ├── test_run_week1.py
│   ├── test_simulator.py
│   └── test_week4_analytics.py
├── web/
│   ├── .gitignore
│   ├── .oxlintrc.json
│   ├── index.html
│   ├── package-lock.json
│   ├── package.json
│   ├── public/
│   │   ├── data/
│   │   │   ├── sample_match_1.json
│   │   │   ├── sample_match_2.json
│   │   │   ├── sample_match_3.json
│   │   │   ├── week3_training_metrics.json
│   │   │   └── week4_results.json
│   │   └── plots/
│   │       ├── before_after_defense.png
│   │       ├── learning_curve.png
│   │       └── strategy_clusters_pca.png
│   ├── src/
│   │   ├── App.css
│   │   ├── App.tsx
│   │   ├── index.css
│   │   ├── main.tsx
│   │   ├── replay.ts
│   │   └── types.ts
│   ├── tsconfig.app.json
│   ├── tsconfig.json
│   ├── tsconfig.node.json
│   └── vite.config.ts
├── run_week1.py
├── run_week2.py
├── run_week3.py
├── run_week4.py
└── README.md
```

`web/node_modules/` and `web/dist/` are generated and ignored by Git.

## Quick Start

### Python simulation and analytics

Requires Python 3.11+. The simulation engine uses only the standard library. Install the test and Week 4 analytics tools:

```bash
python -m pip install pytest numpy scikit-learn matplotlib
```

Run the test suite and weekly runners from the repository root:

```bash
python -m pytest -q
python run_week1.py
python run_week2.py
python run_week3.py
python run_week4.py
```

`run_week1.py` accepts `--matches`, `--seed`, `--max-ticks`, and `--output-dir`. `run_week2.py` accepts `--log`. `run_week3.py` accepts `--episodes` and `--seed`. `run_week4.py` reads the saved Week 3 policy and metrics from `logs/`.

### Static spectator app

Requires Node.js and npm. The app loads replay and analytics JSON from `web/public/`; no backend service is needed.

```bash
cd web
npm install
npm run dev
```

Create a deployable static build with:

```bash
npm run build
```

Vite writes the static site to `web/dist/`, which can be deployed on Vercel.

## Limitations & Next Steps

- The impostor uses tabular Q-learning; compare against PPO and multi-agent RL as the state/action space grows.
- The ship is an abstract five-room weighted graph, not a full spatial map or real-time simulator.
- Alibis are structured room-and-tick claims; natural-language claims and richer evidence fusion remain future work.
