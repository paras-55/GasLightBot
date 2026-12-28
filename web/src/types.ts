export type AgentRole = 'Crewmate' | 'Impostor'

export interface AgentSnapshot {
  agent_id: string
  role: AgentRole
  room: string
  task_room: string | null
  alive: boolean
  kill_cooldown: number
}

export interface Sighting {
  tick: number
  observer_id: string
  seen_agent_id: string
  room: string
}

export interface MatchEvent {
  tick: number
  event_type: string
  agent_id: string
  room: string
  from_room: string | null
  target_agent_id: string | null
  task_room: string | null
}

export interface TickRecord {
  tick: number
  sightings: Sighting[]
  events: MatchEvent[]
}

export interface MatchReplay {
  seed: number
  tick_count: number
  initial_agents: AgentSnapshot[]
  final_agents: AgentSnapshot[]
  ticks: TickRecord[]
}

export interface AgentFrame extends AgentSnapshot {
  room: string
  alive: boolean
}

export interface ReplayFrame {
  tick: number
  agents: AgentFrame[]
}

export interface TrainingMetric {
  episode: number
  win_rate: number
  catch_rate: number
  avg_reward: number
  epsilon: number
}

export interface Week3Metrics {
  episodes: number
  seed: number
  rolling_metrics: TrainingMetric[]
}

export interface DefenseMetrics {
  impostor_catch_rate_pct: number
  impostor_win_rate_pct: number
  false_positive_rate_pct: number
}

export interface Week4Results {
  episode_counts: Record<string, number>
  suspicion_scorer: {
    target: string
    models: Record<
      string,
      {
        accuracy: number
        precision: number
        recall: number
        f1: number
        roc_auc: number
      }
    >
  }
  strategy_clustering: {
    kmeans_cluster_count: number
    kmeans_silhouette_score: number | null
    dbscan_cluster_count: number
    dbscan_outlier_count: number
  }
  patched_defense: {
    baseline_fol_only: DefenseMetrics
    patched_fol_behavioral_rules: DefenseMetrics
    trained_episode_count: number
    safe_control_episode_count: number
    alibi_ratio_threshold: number
    unseen_elimination_threshold: number
  }
}
