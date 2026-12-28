import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AnimatePresence,
  LayoutGroup,
  motion,
} from 'motion/react'
import './App.css'
import { buildFeedItems, buildReplayFrames } from './replay'
import type { FeedItem } from './replay'
import type {
  MatchReplay,
  ReplayFrame,
  Week3Metrics,
  Week4Results,
} from './types'
import { ReplayPage } from './ReplayPage'
import { BenchmarksPage, GuidePage } from './DashboardPages'

const MATCH_FILES = [
  '/data/sample_match_1.json',
  '/data/sample_match_2.json',
  '/data/sample_match_3.json',
]
const NAV_ITEMS = [
  { id: 'replay', number: '01', label: 'Match Replay Arena' },
  { id: 'benchmarks', number: '02', label: 'RL & Defense Benchmarks' },
  { id: 'guide', number: '03', label: 'How It Works' },
] as const
type ViewId = (typeof NAV_ITEMS)[number]['id']
type PlaybackSpeed = 1 | 2 | 4
type ChartId = 'learning' | 'clusters' | 'defense'

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`)
  return (await response.json()) as T
}

export function App() {
  const [activeView, setActiveView] = useState<ViewId>('replay')
  const [matches, setMatches] = useState<MatchReplay[]>([])
  const [selectedMatch, setSelectedMatch] = useState(0)
  const [training, setTraining] = useState<Week3Metrics | null>(null)
  const [results, setResults] = useState<Week4Results | null>(null)
  const [loadError, setLoadError] = useState('')
  const [tick, setTick] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<PlaybackSpeed>(1)
  const [brainView, setBrainView] = useState(false)
  const [webglFallback, setWebglFallback] = useState(false)
  const [cameraPreset, setCameraPreset] = useState<'iso' | 'top' | 'hero' | 'follow'>('hero')
  const [selectedRoom, setSelectedRoom] = useState('Cafeteria')
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null)
  const [heatmap, setHeatmap] = useState(false)
  const [chartTab, setChartTab] = useState<ChartId>('learning')
  const [zoomChart, setZoomChart] = useState<ChartId | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([
      ...MATCH_FILES.map((path) => fetchJson<MatchReplay>(path)),
      fetchJson<Week3Metrics>('/data/week3_training_metrics.json'),
      fetchJson<Week4Results>('/data/week4_results.json'),
    ])
      .then((loaded) => {
        if (!active) return
        setMatches(loaded.slice(0, 3) as MatchReplay[])
        setTraining(loaded[3] as Week3Metrics)
        setResults(loaded[4] as Week4Results)
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Data load failed.')
      })
    return () => { active = false }
  }, [])

  const match = matches[selectedMatch]
  const frames = useMemo(() => match ? buildReplayFrames(match) : [], [match])
  const maxTick = match?.tick_count ?? 0
  const frame: ReplayFrame | undefined = frames[Math.min(tick, frames.length - 1)]
  const previousFrame: ReplayFrame | undefined =
    frames[Math.max(0, Math.min(tick - 1, frames.length - 1))]
  const feedItems: FeedItem[] = useMemo(
    () => match ? buildFeedItems(match, tick) : [],
    [match, tick],
  )

  useEffect(() => {
    if (!playing || tick >= maxTick) return
    const timer = window.setTimeout(
      () => setTick((current) => Math.min(maxTick, current + 1)),
      1000 / speed,
    )
    return () => window.clearTimeout(timer)
  }, [playing, speed, tick, maxTick])

  const fallbackToSchematic = useCallback(() => setWebglFallback(true), [])

  function chooseMatch(index: number) {
    setSelectedMatch(index)
    setTick(0)
    setPlaying(false)
    setWebglFallback(false)
    setSelectedRoom('Cafeteria')
    setSelectedAgent(null)
    setCameraPreset('hero')
  }

  function step(delta: number) {
    setPlaying(false)
    setTick((current) => Math.max(0, Math.min(maxTick, current + delta)))
  }

  function togglePlay() {
    if (tick >= maxTick) {
      setTick(0)
      setPlaying(true)
    } else {
      setPlaying((current) => !current)
    }
  }

  const aliveCrew = frame?.agents.filter(
    (agent) => agent.alive && agent.role === 'Crewmate',
  ).length ?? 0
  const replayLabel = match
    ? `SAMPLE MATCH ${selectedMatch + 1} · SEED ${match.seed}`
    : 'REPLAY PENDING'

  return (
    <div className="command-app">
      <header className="command-bar">
        <button className="brand-lockup" onClick={() => setActiveView('replay')}>
          <span className="brand-glyph">G<span /></span>
          <span className="brand-type"><strong>GASLIGHT</strong><small>SHIP INTELLIGENCE OS</small></span>
        </button>
        <LayoutGroup id="command-navigation">
          <nav className="command-nav" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => (
              <button
                className={`command-nav-item ${activeView === item.id ? 'is-active' : ''}`}
                key={item.id}
                onClick={() => setActiveView(item.id)}
              >
                <span className="nav-index">{item.number}</span>{item.label}
                {activeView === item.id && (
                  <motion.i
                    className="nav-indicator"
                    layoutId="active-nav-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
              </button>
            ))}
          </nav>
        </LayoutGroup>
        <div className="telemetry-pill">
          <span className="telemetry-live"><i /> SIM LIVE</span>
          <span className="telemetry-divider" /><span>T{String(tick).padStart(3, '0')}</span>
          <span className="telemetry-divider" /><span><b>{aliveCrew}</b> CREW</span>
          <span className="telemetry-divider" /><span className="telemetry-replay">{replayLabel}</span>
        </div>
      </header>

      <main className="main-stage">
        {loadError ? (
          <div className="load-error" role="alert"><strong>Intelligence feed offline</strong><span>{loadError}</span></div>
        ) : !match || !frame || !previousFrame || !training || !results ? (
          <div className="loading-state"><i /> Loading ship intelligence…</div>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              className="page-transition"
              key={activeView}
              initial={{ opacity: 0, y: 8, filter: 'blur(2px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -6, filter: 'blur(2px)' }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              {activeView === 'replay' && (
                <ReplayPage
                  match={match}
                  frame={frame}
                  previousFrame={previousFrame}
                  feedItems={feedItems}
                  tick={tick}
                  maxTick={maxTick}
                  playing={playing && tick < maxTick}
                  speed={speed}
                  brainView={brainView}
                  selectedMatch={selectedMatch}
                  webglFallback={webglFallback}
                  cameraPreset={cameraPreset}
                  selectedRoom={selectedRoom}
                  selectedAgent={selectedAgent}
                  heatmap={heatmap}
                  onChooseMatch={chooseMatch}
                  onTogglePlay={togglePlay}
                  onStep={step}
                  onReset={() => { setPlaying(false); setTick(0) }}
                  onTickChange={(value) => { setPlaying(false); setTick(value) }}
                  onSpeedChange={setSpeed}
                  onToggleBrain={() => setBrainView((current) => !current)}
                  onWebglUnavailable={fallbackToSchematic}
                  onCameraPreset={setCameraPreset}
                  onRoomSelect={(room) => { setSelectedRoom(room); setCameraPreset('iso') }}
                  onAgentSelect={setSelectedAgent}
                  onToggleHeatmap={() => setHeatmap((current) => !current)}
                />
              )}
              {activeView === 'benchmarks' && (
                <BenchmarksPage
                  results={results}
                  training={training}
                  chartTab={chartTab}
                  zoomChart={zoomChart}
                  onChartTab={setChartTab}
                  onZoom={setZoomChart}
                />
              )}
              {activeView === 'guide' && <GuidePage />}
            </motion.section>
          </AnimatePresence>
        )}
      </main>
      <footer className="command-footer">
        <span>GASLIGHT BOT <i>///</i> ADVERSARIAL AGENT SANDBOX</span>
        <span>STATIC BUILD · ARTIFACTS FROM /PUBLIC/DATA</span>
      </footer>
    </div>
  )
}

export default App
