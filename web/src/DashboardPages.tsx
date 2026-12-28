import { useEffect, useState } from 'react'
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  useReducedMotion,
} from 'motion/react'
import type { CSSProperties } from 'react'
import type { TrainingMetric, Week3Metrics, Week4Results } from './types'

export type ChartId = 'learning' | 'clusters' | 'defense'

export function BenchmarksPage({
  results,
  training,
  chartTab,
  zoomChart,
  onChartTab,
  onZoom,
}: {
  results: Week4Results
  training: Week3Metrics
  chartTab: ChartId
  zoomChart: ChartId | null
  onChartTab: (tab: ChartId) => void
  onZoom: (tab: ChartId | null) => void
}) {
  const baseline = results.patched_defense.baseline_fol_only
  const patched = results.patched_defense.patched_fol_behavioral_rules
  const cluster = results.strategy_clustering
  const winDrop = baseline.impostor_win_rate_pct - patched.impostor_win_rate_pct
  const charts: Record<ChartId, { title: string; caption: string; src: string }> = {
    learning: {
      title: 'LEARNING CURVE',
      caption: 'The impostor learns a higher-win, lower-catch policy over the recorded training windows.',
      src: '/plots/learning_curve.png',
    },
    clusters: {
      title: 'STRATEGY CLUSTERS',
      caption: 'PCA projects trained-policy behavior; each point is colored by its K-Means strategy cluster.',
      src: '/plots/strategy_clusters_pca.png',
    },
    defense: {
      title: 'BEFORE VS. AFTER DEFENSE',
      caption: 'The behavioral patch catches evasive wins missed by baseline FOL on the same trained runs.',
      src: '/plots/before_after_defense.png',
    },
  }
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><span /> MODEL PERFORMANCE / VERIFIED ARTIFACTS</div>
          <h1>RL &amp; Defense <em>Benchmarks</em></h1>
          <p>Policy and defense outcomes linked directly to the saved Week 3–4 data.</p>
        </div>
        <span className="data-chip"><i /> {results.episode_counts.trained + results.episode_counts.random} EPISODES ANALYZED</span>
      </div>
      <div className="metric-grid">
        <MetricCard label="BASELINE FOL CATCH" value={`${baseline.impostor_catch_rate_pct.toFixed(1)}%`} numeric={baseline.impostor_catch_rate_pct} suffix="%" decimals={1} note={`Patched ${patched.impostor_catch_rate_pct.toFixed(1)}%`} tone="cyan" />
        <MetricCard label="IMPOSTOR WIN RATE" value={`${baseline.impostor_win_rate_pct.toFixed(1)}%`} numeric={baseline.impostor_win_rate_pct} suffix="%" decimals={1} note={`→ ${patched.impostor_win_rate_pct.toFixed(1)}% · −${winDrop.toFixed(1)} pts`} tone="blue" />
        <MetricCard label="FALSE POSITIVES" value={`${patched.false_positive_rate_pct.toFixed(1)}%`} numeric={patched.false_positive_rate_pct} suffix="%" decimals={1} note={`${results.patched_defense.safe_control_episode_count} honest controls`} tone="green" />
        <MetricCard label="K-MEANS SILHOUETTE" value={cluster.kmeans_silhouette_score?.toFixed(3) ?? 'N/A'} numeric={cluster.kmeans_silhouette_score ?? 0} decimals={3} note={`${cluster.kmeans_cluster_count} clusters`} tone="violet" />
        <MetricCard label="DBSCAN OUTLIERS" value={`${cluster.dbscan_outlier_count}`} numeric={cluster.dbscan_outlier_count} decimals={0} note={`${cluster.dbscan_cluster_count} dense groups`} tone="amber" />
        <MetricCard label="TRAINING RUN" value={training.episodes.toLocaleString()} numeric={training.episodes} decimals={0} note={`Seed ${training.seed} · Q-learning`} tone="blue" />
      </div>
      <div className="analysis-layout">
        <section className="panel-frame learning-panel">
          <div className="panel-titlebar">
            <div><small>WEEK 03 / Q-LEARNING</small><h2>Training telemetry</h2></div>
            <span className="data-chip compact">{training.episodes.toLocaleString()} EPISODES</span>
          </div>
          {chartTab === 'learning' && <LearningCurve metrics={training.rolling_metrics} />}
          {chartTab === 'defense' && <DefenseComparison baseline={baseline} patched={patched} />}
          {chartTab === 'clusters' && <ClusterSummary cluster={cluster} />}
        </section>
        <section className="panel-frame plot-panel">
          <div className="panel-titlebar">
            <div><small>WEEK 04 / REAL PLOT OUTPUTS</small><h2>{charts[chartTab].title}</h2></div>
            <button className="zoom-button" onClick={() => onZoom(chartTab)}>↗ INSPECT</button>
          </div>
          <div className="plot-tabs" role="tablist">
            {([
              ['learning', 'LEARNING'],
              ['clusters', 'CLUSTERS'],
              ['defense', 'DEFENSE PATCH'],
            ] as [ChartId, string][]).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={chartTab === id}
                className={chartTab === id ? 'selected' : ''}
                onClick={() => onChartTab(id)}
              >{label}</button>
            ))}
          </div>
          <div className="raw-artifact-callout">
            <span>MATPLOTLIB EXPORT · ORIGINAL PNG PRESERVED</span>
            <button className="zoom-button" onClick={() => onZoom(chartTab)}>INSPECT RAW ARTIFACT ↗</button>
          </div>
          <p className="plot-caption">{charts[chartTab].caption}</p>
        </section>
      </div>
      <AnimatePresence>
        {zoomChart && (
          <motion.div
            className="plot-lightbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => onZoom(null)}
          >
            <motion.div
              className="plot-lightbox-inner"
              initial={{ scale: 0.94, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 280, damping: 25 }}
              onClick={(event) => event.stopPropagation()}
            >
              <RawArtifact image={charts[zoomChart].src} title={charts[zoomChart].title} onClose={() => onZoom(null)} />
              <p>{charts[zoomChart].caption}</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

function MetricCard({
  label, value, numeric, suffix = '', decimals = 1, note, tone,
}: {
  label: string
  value: string
  numeric?: number
  suffix?: string
  decimals?: number
  note: string
  tone: string
}) {
  const y = useMotionValue(0)
  const springY = useSpring(y, { stiffness: 320, damping: 25 })
  const count = useMotionValue(0)
  const springCount = useSpring(count, { stiffness: 95, damping: 21 })
  const display = useTransform(springCount, (latest) =>
    `${decimals === 0 ? Math.round(latest).toLocaleString() : latest.toFixed(decimals)}${suffix}`,
  )
  useEffect(() => { count.set(numeric ?? 0) }, [count, numeric])
  return (
    <motion.article
      className={`metric-card tone-${tone}`}
      style={{ y: springY }}
      onHoverStart={() => y.set(-3)}
      onHoverEnd={() => y.set(0)}
    >
      <div><small>{label}</small><i /></div>
      {numeric === undefined ? <strong>{value}</strong> : <motion.strong>{display}</motion.strong>}
      <span>{note}</span>
    </motion.article>
  )
}

function LearningCurve({ metrics }: { metrics: TrainingMetric[] }) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const points = metrics.map((metric, index) => ({
    x: 48 + (index / Math.max(1, metrics.length - 1)) * 600,
    winY: 176 - metric.win_rate * 142,
    catchY: 176 - metric.catch_rate * 142,
  }))
  const selected = metrics[hoverIndex ?? metrics.length - 1]
  const winLine = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.winY}`).join(' ')
  const catchLine = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.catchY}`).join(' ')
  return (
    <div className="learning-curve">
      <div className="curve-toolbar">
        <div className="curve-toggle">
          <span><i className="win-line" /> WIN RATE</span>
          <span><i className="catch-line" /> CATCH RATE</span>
        </div>
        <strong>{selected ? `EP ${selected.episode.toLocaleString()} · WIN ${(selected.win_rate * 100).toFixed(1)}% · CATCH ${(selected.catch_rate * 100).toFixed(1)}%` : '—'}</strong>
      </div>
      <svg
        viewBox="0 0 690 220"
        className="training-svg"
        role="img"
        aria-label="Recorded win and catch rates across training episodes"
        onPointerMove={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect()
          const x = ((event.clientX - bounds.left) / bounds.width) * 690
          const index = Math.round(((x - 48) / 600) * (metrics.length - 1))
          setHoverIndex(Math.max(0, Math.min(metrics.length - 1, index)))
        }}
        onPointerLeave={() => setHoverIndex(null)}
      >
        {[34, 81, 128, 176].map((y, index) => (
          <g key={y}><line x1="48" x2="648" y1={y} y2={y} /><text x="39" y={y + 3} textAnchor="end">{100 - index * 33}%</text></g>
        ))}
        <motion.path d={winLine} className="training-path win_rate"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.15, ease: 'easeOut' }} />
        <motion.path d={catchLine} className="training-path catch_rate"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.35, ease: 'easeOut' }} />
        {points.map((point, index) => (
          <g key={metrics[index].episode} className="training-points">
            <circle cx={point.x} cy={point.winY} r={index === hoverIndex ? 5 : 3.2} className="training-point win_rate">
              <title>{`Episode ${metrics[index].episode}: win ${(metrics[index].win_rate * 100).toFixed(1)}%`}</title>
            </circle>
            <circle cx={point.x} cy={point.catchY} r={index === hoverIndex ? 5 : 3.2} className="training-point catch_rate">
              <title>{`Episode ${metrics[index].episode}: catch ${(metrics[index].catch_rate * 100).toFixed(1)}%`}</title>
            </circle>
          </g>
        ))}
        {selected && <text x="648" y="207" textAnchor="end">ε {selected.epsilon.toFixed(3)} · REWARD {selected.avg_reward.toFixed(2)}</text>}
        <text x="48" y="207">EPISODE {metrics[0]?.episode}</text>
      </svg>
      <div className="curve-foot"><span>WEEK3_TRAINING_METRICS.JSON</span><span>RECORDED ROLLING WINDOWS</span></div>
    </div>
  )
}

function DefenseComparison({ baseline, patched }: {
  baseline: Week4Results['patched_defense']['baseline_fol_only']
  patched: Week4Results['patched_defense']['patched_fol_behavioral_rules']
}) {
  const groups = [
    { label: 'IMPOSTOR CAUGHT', baseline: baseline.impostor_catch_rate_pct, patched: patched.impostor_catch_rate_pct },
    { label: 'IMPOSTOR WIN RATE', baseline: baseline.impostor_win_rate_pct, patched: patched.impostor_win_rate_pct },
  ]
  const [hover, setHover] = useState<{ group: string; label: string; value: number } | null>(null)
  return (
    <div className="defense-chart-wrap">
      <div className="native-chart-legend"><span><i className="baseline-swatch" /> BASELINE FOL</span><span><i className="patched-swatch" /> PATCHED DEFENSE</span></div>
      <svg className="defense-chart" viewBox="0 0 640 230" role="img" aria-label="Baseline and patched defense catch and impostor win rates">
        {[0, 25, 50, 75, 100].map((value) => {
          const y = 185 - value * 1.5
          return <g key={value}><line className="chart-gridline" x1="48" x2="620" y1={y} y2={y} /><text className="chart-axis-label" x="38" y={y + 3} textAnchor="end">{value}%</text></g>
        })}
        {groups.map((group, index) => {
          const center = 207 + index * 270
          return (
            <g key={group.label}>
              {[{ label: 'BASELINE', value: group.baseline, x: center - 37, className: 'baseline-bar' },
                { label: 'PATCHED', value: group.patched, x: center + 4, className: 'patched-bar' }].map((bar) => (
                <motion.rect key={bar.label} className={bar.className} x={bar.x} width="32" rx="3"
                  initial={{ y: 185, height: 0 }} animate={{ y: 185 - bar.value * 1.5, height: bar.value * 1.5 }}
                  transition={{ type: 'spring', stiffness: 90, damping: 18 }}
                  onMouseEnter={() => setHover({ group: group.label, label: bar.label, value: bar.value })}
                  onMouseLeave={() => setHover(null)}>
                  <title>{`${bar.label} ${group.label.toLowerCase()}: ${bar.value.toFixed(2)}%`}</title>
                </motion.rect>
              ))}
              <text className="chart-x-label" x={center} y="207" textAnchor="middle">{group.label}</text>
            </g>
          )
        })}
      </svg>
      <div className="chart-exact-value">{hover ? `${hover.label} · ${hover.group}: ${hover.value.toFixed(2)}%` : 'Hover a bar to inspect the exact recorded percentage.'}</div>
    </div>
  )
}

function ClusterSummary({ cluster }: { cluster: Week4Results['strategy_clustering'] }) {
  const metrics = [
    { label: 'K-MEANS CLUSTERS', value: cluster.kmeans_cluster_count, max: Math.max(cluster.kmeans_cluster_count, cluster.dbscan_cluster_count, 1), color: '#a78bfa' },
    { label: 'DBSCAN GROUPS', value: cluster.dbscan_cluster_count, max: Math.max(cluster.kmeans_cluster_count, cluster.dbscan_cluster_count, 1), color: '#22d3ee' },
    { label: 'DBSCAN OUTLIERS', value: cluster.dbscan_outlier_count, max: Math.max(cluster.dbscan_outlier_count, 1), color: '#f59e0b' },
  ]
  return (
    <div className="cluster-summary">
      <div className="cluster-score"><small>K-MEANS SILHOUETTE SCORE</small><strong>{cluster.kmeans_silhouette_score?.toFixed(3) ?? 'N/A'}</strong><span>Recorded clustering quality</span></div>
      <div className="cluster-bars">{metrics.map((metric) => (
        <div className="cluster-row" key={metric.label}>
          <span>{metric.label}<b>{metric.value}</b></span>
          <div><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: metric.value / metric.max }} style={{ background: metric.color, transformOrigin: 'left' }} /></div>
        </div>
      ))}</div>
    </div>
  )
}

function RawArtifact({ image, title, onClose }: { image: string; title: string; onClose: () => void }) {
  const [darkPreview, setDarkPreview] = useState(true)
  return (
    <>
      <header><span>{title} / RAW MATPLOTLIB ARTIFACT</span><div><button onClick={() => setDarkPreview((value) => !value)}>{darkPreview ? 'DARK PREVIEW' : 'ORIGINAL'}</button><button onClick={onClose}>CLOSE ×</button></div></header>
      <img className={darkPreview ? 'dark-preview' : ''} src={image} alt={title} />
    </>
  )
}

const MODULES = [
  {
    id: 'search', number: '01', name: 'Search & Pathfinding', short: 'WEIGHTED A*',
    color: '#22D3EE', file: 'engine/map_graph.py',
    detail: 'Crewmates navigate the five-room ship using a weighted undirected graph. A* finds the least-cost route between rooms while the simulator records movement as structured events.',
    algorithms: ['A* search', 'Weighted graph', 'Shortest route'],
  },
  {
    id: 'fol', number: '02', name: 'First-Order Logic', short: 'EVIDENCE ENGINE',
    color: '#10B981', file: 'defender/fol_engine.py',
    detail: 'The detective ingests sightings and alibis, then reasons forward over contradictions and backward over whether travel between rooms was physically possible.',
    algorithms: ['Forward chaining', 'Backward reachability', 'Travel-cost proof'],
  },
  {
    id: 'supervised', number: '03', name: 'Supervised Learning', short: 'SUSPICION SCORING',
    color: '#3B82F6', file: 'analytics/episode_analyzer.py',
    detail: 'Episode behavior becomes a numeric feature vector. Gaussian Naive Bayes and Logistic Regression learn to classify random and trained policy episodes.',
    algorithms: ['GaussianNB', 'Logistic Regression', 'StandardScaler'],
  },
  {
    id: 'unsupervised', number: '04', name: 'Unsupervised Learning', short: 'STRATEGY PERSONAS',
    color: '#A78BFA', file: 'analytics/episode_analyzer.py',
    detail: 'The trained policy’s behavior is standardized, clustered, and projected into two dimensions to help interpret strategy patterns and outliers.',
    algorithms: ['K-Means', 'DBSCAN', 'PCA'],
  },
  {
    id: 'rl', number: '05', name: 'Reinforcement Learning', short: 'ADVERSARY POLICY',
    color: '#F59E0B', file: 'attacker/q_impostor.py',
    detail: 'A tabular impostor policy learns by interacting with the simulation. Reward shaping balances successful eliminations, alibis, and detection by the FOL detective.',
    algorithms: ['Tabular Q-learning', 'ε-greedy actions', 'Reward shaping'],
  },
] as const
type ModuleId = (typeof MODULES)[number]['id']

export function GuidePage() {
  const [selectedId, setSelectedId] = useState<ModuleId>('search')
  const reduceMotion = useReducedMotion()
  const selected = MODULES.find((module) => module.id === selectedId) ?? MODULES[0]
  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow"><span /> SYSTEM ARCHITECTURE / CLOSED LOOP</div>
          <h1>How It <em>Works</em></h1>
          <p>Five connected disciplines turn simulation into adversarial evaluation.</p>
        </div>
        <span className="data-chip">05 NODES <i>///</i> ONE LOOP</span>
      </div>
      <div className="pipeline-frame">
        <svg className="pipeline-svg" viewBox="0 0 1000 300" role="img" aria-label="Animated closed-loop pipeline connecting five AI modules">
          <defs>
            <linearGradient id="pipelineEnergy" x1="0" x2="1">
              <stop offset="0%" stopColor="#22d3ee" /><stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>
          {MODULES.slice(0, -1).map((module, index) => {
            const start = 120 + index * 200
            const end = start + 160
            const path = `M ${start} 110 C ${start + 42} 48, ${end - 42} 48, ${end} 110`
            return (
              <g key={module.id}>
                <path id={`pipeline-link-${index}`} d={path} className="pipeline-path" />
                <motion.path d={path} className="pipeline-path-active" initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }} transition={{ duration: 1.15, delay: index * 0.1 }} />
                {!reduceMotion && (
                  <circle r="4" fill={module.color}>
                    <animateMotion dur={`${4.8 + index * 0.35}s`} begin={`${index * 0.68}s`} repeatCount="indefinite">
                      <mpath href={`#pipeline-link-${index}`} />
                    </animateMotion>
                  </circle>
                )}
              </g>
            )
          })}
          <path id="pipeline-feedback" d="M 900 139 C 970 273, 35 273, 100 139" className="pipeline-path feedback-path" />
          <motion.path d="M 900 139 C 970 273, 35 273, 100 139" className="pipeline-path-active feedback-active"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.4, delay: 0.5 }} />
          {!reduceMotion && (
            <circle r="4.5" fill="#f59e0b">
              <animateMotion dur="8s" begin="1s" repeatCount="indefinite"><mpath href="#pipeline-feedback" /></animateMotion>
            </circle>
          )}
          <text x="500" y="278" textAnchor="middle" className="pipeline-feedback-label">DEFENSE PATCH · FEEDBACK TO POLICY</text>
        </svg>
        <div className="pipeline-nodes">
          {MODULES.map((module, index) => (
            <motion.button
              className={`pipeline-node ${selectedId === module.id ? 'selected' : ''}`}
              style={{ '--node-color': module.color, left: `${10 + index * 20}%` } as CSSProperties}
              key={module.id}
              onClick={() => setSelectedId(module.id)}
              aria-pressed={selectedId === module.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 24, delay: index * 0.07 }}
              whileHover={{ y: -5, scale: 1.025 }}
              whileTap={{ scale: 0.98 }}
            >
              <span className="node-orbit"><i>{module.number}</i><b /></span>
              <strong>{module.name}</strong><small>{module.short}</small>
            </motion.button>
          ))}
        </div>
      </div>
      <AnimatePresence mode="wait">
        <motion.section
          className="module-drawer panel-frame"
          key={selected.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -5 }}
          transition={{ type: 'spring', stiffness: 310, damping: 28 }}
          style={{ '--module-color': selected.color } as CSSProperties}
        >
          <div className="drawer-index">{selected.number}</div>
          <div className="drawer-copy">
            <small>{selected.short} / MODULE DETAIL</small><h2>{selected.name}</h2>
            <p>{selected.detail}</p>
            <div className="algorithm-list">{selected.algorithms.map((item) => <span key={item}>{item}</span>)}</div>
            <div className="repo-path"><small>IMPLEMENTATION</small><code>{selected.file}</code></div>
          </div>
          <ModuleVisual module={selected} reduceMotion={Boolean(reduceMotion)} />
        </motion.section>
      </AnimatePresence>
      <div className="loop-caption"><i /> SELECT A NODE TO TRACE THE IMPLEMENTATION <span>REPLAY → REASON → LEARN → ADAPT</span></div>
    </>
  )
}

function ModuleVisual({ module, reduceMotion }: {
  module: (typeof MODULES)[number]
  reduceMotion: boolean
}) {
  return (
    <div className="drawer-graphic" aria-hidden="true" style={{ '--module-color': module.color } as CSSProperties}>
      <svg viewBox="0 0 180 180">
        <motion.circle cx="90" cy="90" r="67" fill="none" stroke="currentColor" strokeWidth="1"
          strokeDasharray="3 7" animate={reduceMotion ? {} : { rotate: 360 }}
          transition={{ duration: 34, repeat: Infinity, ease: 'linear' }} />
        <motion.circle cx="90" cy="90" r="48" fill="none" stroke="currentColor" strokeWidth="2"
          strokeDasharray="45 18" animate={reduceMotion ? {} : { rotate: -360 }}
          transition={{ duration: 22, repeat: Infinity, ease: 'linear' }} />
        {module.id === 'search' && <g className="module-visual-lines"><path d="M48 113 76 63 104 104 132 55M48 113 104 104 132 55" />{[[48,113],[76,63],[104,104],[132,55]].map(([x,y])=><circle key={x} cx={x} cy={y} r="5" />)}</g>}
        {module.id === 'fol' && <g className="module-visual-lines"><path d="M90 52v32M90 84 58 118M90 84l32 34" /><circle cx="90" cy="48" r="8" /><circle cx="58" cy="122" r="7" /><circle cx="122" cy="122" r="7" /></g>}
        {module.id === 'supervised' && <g className="module-visual-lines"><path d="M52 124V94h16v30M82 124V70h16v54M112 124V48h16v76M46 136h90" /><path d="m51 81 30-20 27 9 23-25" className="module-trend" /></g>}
        {module.id === 'unsupervised' && <g className="module-visual-points">{[[58,64],[68,76],[53,88],[108,62],[122,75],[111,91],[82,112],[94,125],[72,129]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="5" className={`cluster-dot cluster-${i%3}`} />)}</g>}
        {module.id === 'rl' && <g className="module-visual-lines"><path d="M56 60h26v26H56zM98 60h26v26H98zM56 102h26v26H56zM98 102h26v26H98z" /><path d="M83 73h12m-5-5 5 5-5 5M82 115h12" /></g>}
        <text x="90" y="96" textAnchor="middle" className="module-visual-number">{module.number}</text>
      </svg>
      <span>{module.id.toUpperCase()} / LIVE MODULE</span>
    </div>
  )
}
