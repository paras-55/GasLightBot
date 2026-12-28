import { useEffect, useMemo, useState } from 'react'
import './App.css'
import { buildFeedItems, buildReplayFrames } from './replay'
import type { FeedItem } from './replay'
import type {
  AgentFrame,
  MatchReplay,
  ReplayFrame,
  Week3Metrics,
  Week4Results,
} from './types'

type ViewId = 'replay' | 'benchmarks' | 'guide'
type PlaybackSpeed = 1 | 2 | 4

const MATCH_FILES = [
  '/data/sample_match_1.json',
  '/data/sample_match_2.json',
  '/data/sample_match_3.json',
]
const ROOM_GRAPH = [
  { from: 'Cafeteria', to: 'Lab', weight: 2 },
  { from: 'Cafeteria', to: 'Admin', weight: 1 },
  { from: 'Lab', to: 'Reactor', weight: 3 },
  { from: 'Lab', to: 'MedBay', weight: 1 },
  { from: 'Admin', to: 'Reactor', weight: 2 },
  { from: 'Reactor', to: 'MedBay', weight: 2 },
]
const ROOM_POSITIONS: Record<string, { x: number; y: number }> = {
  Cafeteria: { x: 450, y: 82 },
  Lab: { x: 205, y: 218 },
  Admin: { x: 695, y: 218 },
  Reactor: { x: 450, y: 352 },
  MedBay: { x: 205, y: 438 },
}
const NAV_ITEMS: { id: ViewId; number: string; label: string }[] = [
  { id: 'replay', number: '01', label: 'Replay arena' },
  { id: 'benchmarks', number: '02', label: 'RL & defense' },
  { id: 'guide', number: '03', label: 'How it works' },
]

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Could not load ${url}: ${response.status}`)
  }
  return (await response.json()) as T
}

function App() {
  const [activeView, setActiveView] = useState<ViewId>('replay')
  const [matches, setMatches] = useState<MatchReplay[]>([])
  const [selectedMatch, setSelectedMatch] = useState(0)
  const [trainingMetrics, setTrainingMetrics] = useState<Week3Metrics | null>(null)
  const [week4Results, setWeek4Results] = useState<Week4Results | null>(null)
  const [loadError, setLoadError] = useState('')
  const [tick, setTick] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<PlaybackSpeed>(1)
  const [brainView, setBrainView] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([
      ...MATCH_FILES.map((path) => fetchJson<MatchReplay>(path)),
      fetchJson<Week3Metrics>('/data/week3_training_metrics.json'),
      fetchJson<Week4Results>('/data/week4_results.json'),
    ])
      .then((results) => {
        if (!active) return
        setMatches(results.slice(0, 3) as MatchReplay[])
        setTrainingMetrics(results[3] as Week3Metrics)
        setWeek4Results(results[4] as Week4Results)
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(
            error instanceof Error ? error.message : 'Unable to load dashboard data.',
          )
        }
      })
    return () => {
      active = false
    }
  }, [])

  const match = matches[selectedMatch]
  const frames = useMemo(
    () => (match ? buildReplayFrames(match) : []),
    [match],
  )
  const maxTick = match?.tick_count ?? 0
  const frame = frames[Math.min(tick, frames.length - 1)]
  const playbackActive = playing && tick < maxTick
  const feedItems = useMemo(
    () => (match ? buildFeedItems(match, tick) : []),
    [match, tick],
  )

  useEffect(() => {
    if (!playing || tick >= maxTick) return
    const timer = window.setInterval(
      () => setTick((current) => Math.min(maxTick, current + 1)),
      1000 / speed,
    )
    return () => window.clearInterval(timer)
  }, [playing, speed, tick, maxTick])

  function chooseMatch(index: number) {
    setSelectedMatch(index)
    setTick(0)
    setPlaying(false)
  }

  function stepTick(delta: number) {
    setPlaying(false)
    setTick((current) => Math.max(0, Math.min(maxTick, current + delta)))
  }

  function togglePlayback() {
    if (tick >= maxTick) {
      setTick(0)
      setPlaying(true)
    } else {
      setPlaying((current) => !current)
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={() => setActiveView('replay')}>
          <span className="brand-mark">G</span>
          <span>
            <strong>GASLIGHT</strong>
            <small>SHIP INTELLIGENCE</small>
          </span>
        </a>
        <div className="sidebar-label">MISSION CONTROL</div>
        <nav className="main-nav" aria-label="Dashboard views">
          {NAV_ITEMS.map((item) => (
            <button
              className={`nav-item ${activeView === item.id ? 'active' : ''}`}
              key={item.id}
              onClick={() => setActiveView(item.id)}
            >
              <span className="nav-number">{item.number}</span>
              <span>{item.label}</span>
              {activeView === item.id && <span className="nav-active-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="status-led" />
          <span>STATIC SIMULATION</span>
          <small>WEEK 05 · BUILD 1.0</small>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>GASLIGHT BOT</span>
            <span className="crumb-divider">/</span>
            <strong>{NAV_ITEMS.find((item) => item.id === activeView)?.label}</strong>
          </div>
          <div className="topbar-meta">
            <span className="live-indicator"><i /> REPLAY DATA LINKED</span>
            <span className="topbar-separator" />
            <span className="topbar-week">WEEK 05 / SPECTATOR</span>
          </div>
        </header>

        <div className="page-wrap">
          {loadError ? (
            <div className="load-error" role="alert">
              <strong>Dashboard data unavailable</strong>
              <span>{loadError}</span>
            </div>
          ) : !match || !trainingMetrics || !week4Results || !frame ? (
            <div className="loading-state"><span className="loading-pulse" /> Loading match intelligence…</div>
          ) : (
            <>
              {activeView === 'replay' && (
                <ReplayView
                  match={match}
                  frame={frame}
                  feedItems={feedItems}
                  tick={tick}
                  maxTick={maxTick}
                  playing={playbackActive}
                  speed={speed}
                  brainView={brainView}
                  selectedMatch={selectedMatch}
                  onChooseMatch={chooseMatch}
                  onTogglePlay={togglePlayback}
                  onStep={stepTick}
                  onReset={() => { setPlaying(false); setTick(0) }}
                  onTickChange={(value) => { setPlaying(false); setTick(value) }}
                  onSpeedChange={setSpeed}
                  onToggleBrain={() => setBrainView((current) => !current)}
                />
              )}
              {activeView === 'benchmarks' && (
                <BenchmarksView results={week4Results} />
              )}
              {activeView === 'guide' && <HowItWorksView />}
            </>
          )}
        </div>
      </main>
    </div>
  )
}

interface ReplayViewProps {
  match: MatchReplay
  frame: ReplayFrame
  feedItems: FeedItem[]
  tick: number
  maxTick: number
  playing: boolean
  speed: PlaybackSpeed
  brainView: boolean
  selectedMatch: number
  onChooseMatch: (index: number) => void
  onTogglePlay: () => void
  onStep: (delta: number) => void
  onReset: () => void
  onTickChange: (tick: number) => void
  onSpeedChange: (speed: PlaybackSpeed) => void
  onToggleBrain: () => void
}

function ReplayView({
  match,
  frame,
  feedItems,
  tick,
  maxTick,
  playing,
  speed,
  brainView,
  selectedMatch,
  onChooseMatch,
  onTogglePlay,
  onStep,
  onReset,
  onTickChange,
  onSpeedChange,
  onToggleBrain,
}: ReplayViewProps) {
  const livingCrewCount = frame.agents.filter(
    (agent) => agent.alive && agent.role === 'Crewmate',
  ).length
  const impostor = frame.agents.find((agent) => agent.role === 'Impostor')
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> LIVE SIMULATION REVIEW</div>
          <h1>Match Replay <em>Arena</em></h1>
          <p>Reconstruct movement, sightings, and eliminations across the five-room ship.</p>
        </div>
        <label className="match-select-wrap">
          <span className="field-label">REPLAY FILE</span>
          <select
            value={selectedMatch}
            onChange={(event) => onChooseMatch(Number(event.target.value))}
          >
            <option value={0}>Sample Match 1 · Seed 0</option>
            <option value={1}>Sample Match 2 · Seed 1</option>
            <option value={2}>Sample Match 3 · Seed 2</option>
          </select>
        </label>
      </section>

      <section className="replay-stats" aria-label="Current match status">
        <div className="mini-stat">
          <span className="mini-stat-label">CURRENT TICK</span>
          <strong>{String(tick).padStart(3, '0')}<small> / {maxTick}</small></strong>
        </div>
        <div className="mini-stat">
          <span className="mini-stat-label">CREW STATUS</span>
          <strong>{livingCrewCount}<small> / 4 crewmates</small></strong>
        </div>
        <div className="mini-stat">
          <span className="mini-stat-label">IMPOSTOR</span>
          <strong className="danger-text">{impostor?.agent_id ?? '—'}<small> · {impostor?.room ?? '—'}</small></strong>
        </div>
        <div className="mini-stat">
          <span className="mini-stat-label">LOG ENTRIES</span>
          <strong>{feedItems.length.toLocaleString()}<small> observed</small></strong>
        </div>
      </section>

      <div className="replay-grid">
        <section className="panel arena-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">SHIP SCHEMATIC</span>
              <h2>Room activity map</h2>
            </div>
            <div className="brain-toggle">
              <span>Brain View</span>
              <button
                className={`switch ${brainView ? 'on' : ''}`}
                role="switch"
                aria-checked={brainView}
                aria-label="Toggle Brain View"
                onClick={onToggleBrain}
              ><span /></button>
            </div>
          </div>
          <ShipMap frame={frame} />
          <div className="map-legend">
            <span><i className="legend-dot crew-dot" /> Crewmate</span>
            <span><i className="legend-dot imp-dot" /> Impostor</span>
            <span><i className="legend-dead">×</i> Eliminated</span>
            <span className="legend-weight">Corridor labels = travel cost</span>
          </div>
          {brainView && <BrainView match={match} frame={frame} tick={tick} />}
          <div className="playback">
            <div className="playback-buttons">
              <button className="control-button" aria-label="Reset replay" onClick={onReset}>↺</button>
              <button className="control-button" aria-label="Step back" onClick={() => onStep(-1)} disabled={tick === 0}>‹</button>
              <button className="play-button" aria-label={playing ? 'Pause replay' : 'Play replay'} onClick={onTogglePlay}>
                {playing ? 'Ⅱ' : '▶'} <span>{playing ? 'Pause' : 'Play'}</span>
              </button>
              <button className="control-button" aria-label="Step forward" onClick={() => onStep(1)} disabled={tick >= maxTick}>›</button>
              <div className="speed-toggle" aria-label="Playback speed">
                {([1, 2, 4] as PlaybackSpeed[]).map((value) => (
                  <button
                    key={value}
                    className={speed === value ? 'selected' : ''}
                    onClick={() => onSpeedChange(value)}
                    aria-pressed={speed === value}
                  >{value}×</button>
                ))}
              </div>
            </div>
            <div className="scrubber-row">
              <span className="scrubber-start">T{String(tick).padStart(3, '0')}</span>
              <input
                aria-label="Replay tick"
                type="range"
                min={0}
                max={maxTick}
                value={tick}
                onChange={(event) => onTickChange(Number(event.target.value))}
              />
              <span className="scrubber-end">T{String(maxTick).padStart(3, '0')}</span>
            </div>
          </div>
        </section>

        <aside className="panel feed-panel">
          <div className="panel-heading feed-heading">
            <div>
              <span className="panel-kicker">LIVE LOG · TICK ≤ {tick}</span>
              <h2>Event &amp; Logic Feed</h2>
            </div>
            <span className="feed-count">{feedItems.length}</span>
          </div>
          <div className="feed-list">
            {feedItems.length ? feedItems.map((item) => (
              <FeedRow item={item} key={item.id} />
            )) : (
              <div className="empty-feed">
                <span className="empty-feed-icon">⌁</span>
                <strong>Awaiting first tick</strong>
                <span>Advance playback to inspect the ship log.</span>
              </div>
            )}
          </div>
          <div className="feed-footer">
            <span className="status-led" /> STRUCTURED JSON EVENT STREAM
          </div>
        </aside>
      </div>
    </>
  )
}

function ShipMap({ frame }: { frame: ReplayFrame }) {
  const agentsByRoom = new Map<string, AgentFrame[]>()
  for (const agent of frame.agents) {
    const group = agentsByRoom.get(agent.room) ?? []
    group.push(agent)
    agentsByRoom.set(agent.room, group)
  }
  return (
    <div className="ship-map-wrap">
      <svg className="ship-map" viewBox="0 0 900 520" role="img" aria-label={`Ship room map at tick ${frame.tick}`}>
        <defs>
          <filter id="room-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>
        {ROOM_GRAPH.map((edge) => {
          const from = ROOM_POSITIONS[edge.from]
          const to = ROOM_POSITIONS[edge.to]
          const midX = (from.x + to.x) / 2
          const midY = (from.y + to.y) / 2
          return (
            <g key={`${edge.from}-${edge.to}`}>
              <line className="corridor-underlay" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
              <line className="corridor-line" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
              <rect className="weight-label-bg" x={midX - 15} y={midY - 11} width="30" height="20" rx="5" />
              <text className="weight-label" x={midX} y={midY + 4} textAnchor="middle">{edge.weight}</text>
            </g>
          )
        })}
        {Object.entries(ROOM_POSITIONS).map(([room, position]) => {
          const occupants = agentsByRoom.get(room) ?? []
          const livingCount = occupants.filter((agent) => agent.alive).length
          return (
            <g className="room-node" key={room}>
              <rect
                className={`room-card ${livingCount ? 'room-active' : ''}`}
                x={position.x - 78}
                y={position.y - 38}
                width="156"
                height="76"
                rx="12"
              />
              <circle className="room-status-dot" cx={position.x - 60} cy={position.y - 17} r="3" />
              <text className="room-label" x={position.x} y={position.y - 10} textAnchor="middle">{room}</text>
              <text className="room-count" x={position.x} y={position.y + 8} textAnchor="middle">
                {livingCount} ACTIVE {livingCount === 1 ? 'AGENT' : 'AGENTS'}
              </text>
              {occupants.map((agent, index) => {
                const spacing = 23
                const x = position.x + (index - (occupants.length - 1) / 2) * spacing
                const y = position.y + 26
                return (
                  <g
                    className={`agent-token ${agent.role === 'Impostor' ? 'impostor-token' : 'crew-token'} ${agent.alive ? '' : 'eliminated-token'}`}
                    key={agent.agent_id}
                    transform={`translate(${x} ${y})`}
                    aria-label={`${agent.agent_id}, ${agent.role}, ${agent.alive ? 'alive' : 'eliminated'}`}
                  >
                    <circle r="9" />
                    <text y="3">{agent.alive ? agent.agent_id.slice(-1) : '×'}</text>
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function FeedRow({ item }: { item: FeedItem }) {
  const badge = {
    sighting: 'SIGHT',
    move: 'MOVE',
    elimination: 'ELIM',
    task: 'TASK',
  }[item.kind]
  return (
    <article className={`feed-row feed-${item.kind}`}>
      <div className="feed-row-top">
        <span className={`event-badge badge-${item.kind}`}>{badge}</span>
        <span className="feed-tick">T{String(item.tick).padStart(3, '0')}</span>
      </div>
      <p>{item.text}</p>
      <span className="feed-room">{item.room}</span>
    </article>
  )
}

function BrainView({
  match,
  frame,
  tick,
}: {
  match: MatchReplay
  frame: ReplayFrame
  tick: number
}) {
  return (
    <div className="brain-view">
      <div className="brain-title">
        <span>AGENT STATE SNAPSHOT</span>
        <small>FROM REPLAY EVENTS · T{tick}</small>
      </div>
      <div className="brain-grid">
        {frame.agents.map((agent) => {
          const knownSightings = match.ticks
            .filter((record) => record.tick <= tick)
            .flatMap((record) => record.sightings)
            .filter((sighting) => sighting.observer_id === agent.agent_id).length
          return (
            <div className={`brain-agent ${agent.alive ? '' : 'brain-agent-dead'}`} key={agent.agent_id}>
              <span className={`brain-agent-dot ${agent.role === 'Impostor' ? 'imp-dot' : 'crew-dot'}`} />
              <div>
                <strong>{agent.agent_id}</strong>
                <small>{agent.role} · {agent.alive ? agent.room : 'Eliminated'}</small>
              </div>
              <b>{knownSightings}<small> SIGHT</small></b>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function BenchmarksView({ results }: { results: Week4Results }) {
  const defense = results.patched_defense
  const baseline = defense.baseline_fol_only
  const patched = defense.patched_fol_behavioral_rules
  const winDrop = baseline.impostor_win_rate_pct - patched.impostor_win_rate_pct
  const cluster = results.strategy_clustering
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> MODEL PERFORMANCE</div>
          <h1>RL &amp; Defense <em>Benchmarks</em></h1>
          <p>Measured outcomes from the trained impostor policy and closed-loop defense.</p>
        </div>
        <div className="dataset-chip"><span className="status-led" /> WEEK 04 · 300 EPISODES</div>
      </section>
      <section className="kpi-grid">
        <KpiCard
          label="FOL CATCH RATE"
          value={`${baseline.impostor_catch_rate_pct.toFixed(1)}%`}
          detail={`Patched · ${patched.impostor_catch_rate_pct.toFixed(1)}%`}
          accent="blue"
          icon="FOL"
        />
        <KpiCard
          label="IMPOSTOR WIN RATE"
          value={`${baseline.impostor_win_rate_pct.toFixed(1)}%`}
          detail={`→ ${patched.impostor_win_rate_pct.toFixed(1)}% · −${winDrop.toFixed(1)} pts`}
          accent="red"
          icon="Δ"
        />
        <KpiCard
          label="FALSE POSITIVE RATE"
          value={`${patched.false_positive_rate_pct.toFixed(1)}%`}
          detail="Honest witness-supported controls"
          accent="green"
          icon="FP"
        />
        <KpiCard
          label="K-MEANS SILHOUETTE"
          value={cluster.kmeans_silhouette_score?.toFixed(3) ?? 'N/A'}
          detail={`${cluster.kmeans_cluster_count} strategy personas`}
          accent="violet"
          icon="KM"
        />
        <KpiCard
          label="DBSCAN OUTLIERS"
          value={String(cluster.dbscan_outlier_count)}
          detail={`${cluster.dbscan_cluster_count} dense groups`}
          accent="amber"
          icon="DB"
        />
      </section>
      <section className="section-heading">
        <div>
          <span className="panel-kicker">ANALYSIS OUTPUTS</span>
          <h2>Evidence, not intuition</h2>
        </div>
        <span className="section-meta">GENERATED FROM REAL RUN ARTIFACTS</span>
      </section>
      <div className="chart-gallery">
        <ChartCard
          title="Learning curve"
          subtitle="Q-LEARNING · 2,000 EPISODES"
          src="/plots/learning_curve.png"
          alt="Training win rate increases as catch rate decreases over 2,000 episodes."
          caption="The impostor learns to trade risky alibis for safer movement and eliminations."
        />
        <ChartCard
          title="Strategy clusters"
          subtitle="PCA PROJECTION · K-MEANS"
          src="/plots/strategy_clusters_pca.png"
          alt="Two-dimensional PCA plot of three trained impostor strategy clusters."
          caption="Behavioral features form distinct strategy personas in the reduced feature space."
        />
        <ChartCard
          title="Defense impact"
          subtitle="BASELINE VS. CLOSED LOOP"
          src="/plots/before_after_defense.png"
          alt="Grouped bars comparing baseline and patched defense catch and impostor win rates."
          caption="Behavioral rules catch evasive wins missed by FOL while tracking false positives."
        />
      </div>
    </>
  )
}

function KpiCard({
  label,
  value,
  detail,
  accent,
  icon,
}: {
  label: string
  value: string
  detail: string
  accent: string
  icon: string
}) {
  return (
    <article className={`kpi-card kpi-${accent}`}>
      <div className="kpi-top"><span>{label}</span><i>{icon}</i></div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  )
}

function ChartCard({
  title,
  subtitle,
  src,
  alt,
  caption,
}: {
  title: string
  subtitle: string
  src: string
  alt: string
  caption: string
}) {
  return (
    <article className="panel chart-card">
      <div className="chart-card-head">
        <div><h3>{title}</h3><span>{subtitle}</span></div>
        <span className="chart-file">PNG / 180 DPI</span>
      </div>
      <div className="chart-image-wrap"><img src={src} alt={alt} /></div>
      <p>{caption}</p>
    </article>
  )
}

const MODULES = [
  {
    number: '01',
    title: 'Search & pathfinding',
    tag: 'A* · WEIGHTED GRAPH',
    description: 'Agents navigate the five-room ship over weighted, undirected corridors.',
    files: ['engine/map_graph.py'],
    color: 'module-blue',
  },
  {
    number: '02',
    title: 'First-order logic',
    tag: 'BACKWARD + FORWARD CHAINING',
    description: 'Alibis are checked against sightings and physically possible travel time.',
    files: ['defender/fol_engine.py', 'defender/patched_defense.py'],
    color: 'module-green',
  },
  {
    number: '03',
    title: 'Supervised learning',
    tag: 'NAIVE BAYES · LOGISTIC REGRESSION',
    description: 'Episode features train suspicion scorers with leakage-safe validation.',
    files: ['analytics/episode_analyzer.py', 'run_week4.py'],
    color: 'module-violet',
  },
  {
    number: '04',
    title: 'Unsupervised learning',
    tag: 'K-MEANS · DBSCAN · PCA',
    description: 'Strategy behavior is grouped and projected to reveal interpretable personas.',
    files: ['analytics/episode_analyzer.py', 'logs/week4_results.json'],
    color: 'module-amber',
  },
  {
    number: '05',
    title: 'Reinforcement learning',
    tag: 'TABULAR Q-LEARNING',
    description: 'The impostor learns actions from rewards, then is evaluated greedily.',
    files: ['attacker/q_impostor.py', 'run_week3.py'],
    color: 'module-red',
  },
]

function HowItWorksView() {
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> SYSTEM ARCHITECTURE</div>
          <h1>How It <em>Works</em></h1>
          <p>Five learning modules form a complete loop from movement to adaptive defense.</p>
        </div>
        <div className="architecture-mark">5<span>MODULES</span></div>
      </section>
      <section className="module-list">
        {MODULES.map((module) => (
          <article className={`panel module-card ${module.color}`} key={module.number}>
            <div className="module-number">{module.number}</div>
            <div className="module-main">
              <span className="module-tag">{module.tag}</span>
              <h2>{module.title}</h2>
              <p>{module.description}</p>
              <div className="module-files">
                {module.files.map((file) => <code key={file}>{file}</code>)}
              </div>
            </div>
            <div className="module-arrow">↗</div>
          </article>
        ))}
      </section>
      <footer className="architecture-footer">
        <span className="status-led" />
        PURELY STATIC SPECTATOR · ARTIFACTS SERVED FROM <code>web/public/</code>
      </footer>
    </>
  )
}

export default App
