import { Component, lazy, Suspense, useEffect, useMemo, useState } from 'react'
import type { CSSProperties, ErrorInfo, ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { FeedItem } from './replay'
import type { AgentFrame, MatchEvent, MatchReplay, ReplayFrame, Sighting } from './types'
import type { CameraPreset } from './ShipScene'

const ShipScene = lazy(() => import('./ShipScene'))
const ROOM_POSITIONS: Record<string, { x: number; y: number }> = {
  Cafeteria: { x: 450, y: 82 },
  Lab: { x: 205, y: 218 },
  Admin: { x: 695, y: 218 },
  Reactor: { x: 450, y: 352 },
  MedBay: { x: 205, y: 438 },
}
const ROOM_GRAPH = [
  { from: 'Cafeteria', to: 'Lab', weight: 2 },
  { from: 'Cafeteria', to: 'Admin', weight: 1 },
  { from: 'Lab', to: 'Reactor', weight: 3 },
  { from: 'Lab', to: 'MedBay', weight: 1 },
  { from: 'Admin', to: 'Reactor', weight: 2 },
  { from: 'Reactor', to: 'MedBay', weight: 2 },
]

export interface ReplayPageProps {
  match: MatchReplay
  frame: ReplayFrame
  previousFrame: ReplayFrame
  feedItems: FeedItem[]
  tick: number
  maxTick: number
  playing: boolean
  speed: 1 | 2 | 4
  brainView: boolean
  selectedMatch: number
  webglFallback: boolean
  cameraPreset: CameraPreset
  selectedRoom: string
  selectedAgent: string | null
  heatmap: boolean
  onChooseMatch: (index: number) => void
  onTogglePlay: () => void
  onStep: (delta: number) => void
  onReset: () => void
  onTickChange: (tick: number) => void
  onSpeedChange: (speed: 1 | 2 | 4) => void
  onToggleBrain: () => void
  onWebglUnavailable: () => void
  onCameraPreset: (preset: CameraPreset) => void
  onRoomSelect: (room: string) => void
  onAgentSelect: (agentId: string) => void
  onToggleHeatmap: () => void
}

export function ReplayPage(props: ReplayPageProps) {
  const {
    match, frame, previousFrame, feedItems, tick, maxTick, playing, speed,
    brainView, selectedMatch, webglFallback, cameraPreset, selectedRoom,
    selectedAgent, heatmap,
    onChooseMatch, onTogglePlay, onStep, onReset, onTickChange, onSpeedChange,
    onToggleBrain, onWebglUnavailable, onCameraPreset, onRoomSelect,
    onAgentSelect, onToggleHeatmap,
  } = props
  const [feedFilter, setFeedFilter] = useState<'all' | 'moves' | 'sightings' | 'eliminations'>('all')
  const aliveCrew = frame.agents.filter(
    (agent) => agent.alive && agent.role === 'Crewmate',
  ).length
  const impostor = frame.agents.find((agent) => agent.role === 'Impostor')
  const replayLabel = `SAMPLE MATCH ${selectedMatch + 1} · SEED ${match.seed}`
  const currentRecord = match.ticks.find((record) => record.tick === tick)
  const currentEvents: MatchEvent[] = currentRecord?.events ?? []
  const currentSightings: Sighting[] = currentRecord?.sightings ?? []
  const trails = useMemo(() => buildAgentTrails(match, tick), [match, tick])
  const roomHeat = useMemo(() => buildRoomHeat(match, tick), [match, tick])
  const eliminationTicks = useMemo(
    () => match.ticks.filter((record) => record.events.some((event) => event.event_type === 'elimination')).map((record) => record.tick),
    [match],
  )
  const visibleFeed = feedItems.filter((item) => {
    if (feedFilter === 'all') return true
    if (feedFilter === 'moves') return item.kind === 'move' || item.kind === 'task'
    return item.kind === (feedFilter === 'sightings' ? 'sighting' : 'elimination')
  })

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && (
        target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)
      )) return
      if (event.code === 'Space') {
        event.preventDefault()
        onTogglePlay()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        onStep(-1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        onStep(1)
      } else if (event.key.toLowerCase() === 'r') {
        onCameraPreset('hero')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onCameraPreset, onStep, onTogglePlay])

  return (
    <>
      <div className="page-head replay-head">
        <div>
          <div className="eyebrow"><span /> LIVE SIMULATION REVIEW</div>
          <h1>Match Replay <em>Arena</em></h1>
          <p>Reconstruct movement, sightings, and eliminations across the five-room ship.</p>
        </div>
        <label className="replay-select">
          <small>REPLAY SOURCE</small>
          <select value={selectedMatch} onChange={(event) => onChooseMatch(Number(event.target.value))}>
            <option value={0}>Sample Match 1 · Seed 0</option>
            <option value={1}>Sample Match 2 · Seed 1</option>
            <option value={2}>Sample Match 3 · Seed 2</option>
          </select>
        </label>
      </div>
      <div className="replay-toolbar">
        <Telemetry label="CURRENT TICK" value={`T${String(tick).padStart(3, '0')}`} detail={`/ ${maxTick}`} />
        <Telemetry label="ALIVE CREW" value={`${aliveCrew}`} detail="/ 4" />
        <Telemetry label="IMPOSTOR TRACE" value={impostor?.agent_id ?? '—'} detail={`· ${impostor?.room ?? '—'}`} danger />
        <Telemetry label="VISIBLE EVENTS" value={feedItems.length.toLocaleString()} detail="records" />
        <span className="toolbar-file">{replayLabel}</span>
      </div>

      <div className="replay-layout">
        <section className="ship-panel panel-frame">
          <div className="panel-titlebar">
            <div><small>TACTICAL HOLOGRAM / 3D</small><h2>Vessel topology</h2></div>
            <div className="scene-tools">
              <button className={cameraPreset === 'iso' ? 'selected' : ''} onClick={() => onCameraPreset('iso')}>ISOMETRIC</button>
              <button className={cameraPreset === 'top' ? 'selected' : ''} onClick={() => onCameraPreset('top')}>TOP-DOWN</button>
              <button className={cameraPreset === 'hero' ? 'selected' : ''} onClick={() => onCameraPreset('hero')}>HERO ORBIT</button>
            </div>
          </div>
          <div className="agent-selector" aria-label="Select agent to highlight and follow">
            <span>TRACK AGENT</span>
            {frame.agents.map((agent, index) => (
              <button key={agent.agent_id}
                className={`${selectedAgent === agent.agent_id ? 'selected' : ''} ${agent.alive ? '' : 'is-dead'}`}
                style={{ '--agent-color': agent.role === 'Impostor' ? '#ef4444' : ['#22d3ee', '#10b981', '#3b82f6', '#a78bfa'][index % 4] } as CSSProperties}
                aria-pressed={selectedAgent === agent.agent_id}
                onClick={() => { onAgentSelect(agent.agent_id); onCameraPreset('follow') }}>
                <i />{agent.agent_id}<small>{agent.alive ? agent.role === 'Impostor' ? 'IMPOSTOR' : 'CREW' : 'OUT'}</small>
              </button>
            ))}
            {cameraPreset === 'follow' && <button className="follow-release" onClick={() => onCameraPreset('hero')}>RELEASE FOLLOW</button>}
          </div>
          <div className="map-key">
            <span><i className="key-dot crew" /> CREWMATE</span>
            <span><i className="key-dot impostor" /> IMPOSTOR</span>
            <span><i className="key-cross">×</i> ELIMINATED</span>
            <span className="map-key-hint">CORRIDOR LABEL = EDGE WEIGHT</span>
          </div>
          <div className="scene-viewport">
            {webglFallback ? (
              <StaticSchematic frame={frame} onRoomSelect={onRoomSelect} />
            ) : (
              <SceneErrorBoundary fallback={<StaticSchematic frame={frame} onRoomSelect={onRoomSelect} />}>
                <Suspense fallback={<div className="scene-loading">INITIALIZING 3D LINK…</div>}>
                  <ShipScene
                    frame={frame}
                    previousFrame={previousFrame}
                    onRoomSelect={onRoomSelect}
                    onUnavailable={onWebglUnavailable}
                    cameraPreset={cameraPreset}
                    selectedRoom={selectedRoom}
                    selectedAgent={selectedAgent}
                    agentTrails={trails}
                    currentEvents={currentEvents}
                    currentSightings={currentSightings}
                    heatmap={heatmap}
                    brainView={brainView}
                    roomHeat={roomHeat}
                    tick={tick}
                    playing={playing}
                    onAgentSelect={onAgentSelect}
                  />
                </Suspense>
              </SceneErrorBoundary>
            )}
            <div className="scene-overlay scene-overlay-top">
              <span><i className="signal-dot" /> SHIP MAP / LIVE STATE</span>
              <span>SECTOR {String(match.seed).padStart(2, '0')}</span>
            </div>
            <div className="scene-overlay scene-overlay-bottom">
              <span>ROOM INSPECT <b>{selectedRoom.toUpperCase()}</b></span>
              <span>CAMERA LINK <b>{cameraPreset.toUpperCase()}</b></span>
            </div>
            <PlaybackControls
              tick={tick} maxTick={maxTick} playing={playing} speed={speed} brainView={brainView}
              heatmap={heatmap} eliminationTicks={eliminationTicks}
              onTogglePlay={onTogglePlay} onStep={onStep} onReset={onReset}
              onTickChange={onTickChange} onSpeedChange={onSpeedChange}
              onToggleBrain={onToggleBrain} onToggleHeatmap={onToggleHeatmap}
            />
            <div className="keyboard-hints"><kbd>SPACE</kbd> PLAY/PAUSE <kbd>←</kbd><kbd>→</kbd> STEP <kbd>R</kbd> RESET CAMERA</div>
          </div>
          <AnimatePresence>{brainView && <BrainPanel match={match} frame={frame} tick={tick} />}</AnimatePresence>
        </section>

        <aside className="feed-panel panel-frame">
          <div className="panel-titlebar feed-titlebar">
            <div><small>INCOMING EVIDENCE / TICK ≤ {tick}</small><h2>Event &amp; Logic Feed</h2></div>
            <span className="feed-total">{String(feedItems.length).padStart(3, '0')}</span>
          </div>
          <div className="feed-filters" role="tablist" aria-label="Filter event feed">
            {([
              ['all', 'ALL'], ['moves', 'MOVES'], ['sightings', 'SIGHTINGS'], ['eliminations', 'ELIM'],
            ] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={feedFilter === id}
                className={feedFilter === id ? 'selected' : ''}
                onClick={() => setFeedFilter(id)}>{label}</button>
            ))}
          </div>
          <div className="feed-scroll">
            <AnimatePresence initial={false}>
              {visibleFeed.slice(0, 180).map((item, index) => (
                <motion.article
                  className={`feed-event event-${item.kind}`}
                  key={`${item.id}-${feedFilter}`}
                  initial={{ opacity: 0, x: 9, backgroundColor: 'rgba(34,211,238,.18)' }}
                  animate={{ opacity: 1, x: 0, backgroundColor: 'rgba(0,0,0,0)' }}
                  exit={{ opacity: 0, x: -7 }}
                  transition={{ duration: 0.16, delay: Math.min(index * 0.006, 0.12) }}
                  layout
                >
                  <FeedEvent item={item} />
                </motion.article>
              ))}
            </AnimatePresence>
            {visibleFeed.length === 0 && (
              <div className="feed-empty"><b>NO EVENTS IN BUFFER</b><span>Advance the replay to inspect telemetry.</span></div>
            )}
          </div>
          <div className="feed-status"><i /> STREAM VERIFIED <span>STRUCTURED JSON</span></div>
        </aside>
      </div>
    </>
  )
}

function Telemetry({
  label, value, detail, danger = false,
}: {
  label: string
  value: string
  detail: string
  danger?: boolean
}) {
  return (
    <div className="toolbar-metric">
      <small>{label}</small>
      <strong className={danger ? 'telemetry-danger' : ''}>{value}<i>{detail}</i></strong>
    </div>
  )
}

function PlaybackControls({
  tick, maxTick, playing, speed, brainView, heatmap, eliminationTicks,
  onTogglePlay, onStep, onReset, onTickChange, onSpeedChange, onToggleBrain, onToggleHeatmap,
}: {
  tick: number
  maxTick: number
  playing: boolean
  speed: 1 | 2 | 4
  brainView: boolean
  heatmap: boolean
  eliminationTicks: number[]
  onTogglePlay: () => void
  onStep: (delta: number) => void
  onReset: () => void
  onTickChange: (tick: number) => void
  onSpeedChange: (speed: 1 | 2 | 4) => void
  onToggleBrain: () => void
  onToggleHeatmap: () => void
}) {
  return (
    <div className="playback-dock">
      <div className="playback-actions">
        <button className="icon-control" aria-label="Reset replay" onClick={onReset}>↺</button>
        <button className="icon-control" aria-label="Step backward" disabled={tick === 0} onClick={() => onStep(-1)}>‹</button>
        <button className="play-control" onClick={onTogglePlay}><span>{playing ? 'Ⅱ' : '▶'}</span>{playing ? 'PAUSE' : 'PLAY'}</button>
        <button className="icon-control" aria-label="Step forward" disabled={tick >= maxTick} onClick={() => onStep(1)}>›</button>
        <div className="speed-control">
          {([1, 2, 4] as const).map((value) => (
            <button key={value} className={speed === value ? 'selected' : ''} aria-pressed={speed === value} onClick={() => onSpeedChange(value)}>{value}×</button>
          ))}
        </div>
        <button className={`brain-control ${brainView ? 'selected' : ''}`} role="switch" aria-checked={brainView} onClick={onToggleBrain}><i /> BRAIN VIEW</button>
        <button className={`brain-control heat-control ${heatmap ? 'selected' : ''}`} role="switch" aria-checked={heatmap} onClick={onToggleHeatmap}><i /> HEATMAP</button>
      </div>
      <div className="timeline-row">
        <span>T{String(tick).padStart(3, '0')}</span>
        <div className="timeline-track">
          {eliminationTicks.map((eliminationTick) => (
            <i key={eliminationTick} className="elimination-marker"
              style={{ left: `${maxTick ? eliminationTick / maxTick * 100 : 0}%` }}
              title={`Elimination at tick ${eliminationTick}`} />
          ))}
          <motion.i className="timeline-progress" animate={{ width: `${maxTick ? tick / maxTick * 100 : 0}%` }} />
          <input aria-label="Replay tick" type="range" min={0} max={maxTick} value={tick} onChange={(event) => onTickChange(Number(event.target.value))} />
        </div>
        <span>T{String(maxTick).padStart(3, '0')}</span>
      </div>
    </div>
  )
}

function buildAgentTrails(match: MatchReplay, tick: number): Record<string, string[]> {
  const trails: Record<string, string[]> = Object.fromEntries(
    match.initial_agents.map((agent) => [agent.agent_id, [agent.room]]),
  )
  for (const record of match.ticks) {
    if (record.tick > tick) break
    for (const event of record.events) {
      if (event.event_type === 'move' && trails[event.agent_id]) trails[event.agent_id].push(event.room)
    }
  }
  return trails
}

function buildRoomHeat(match: MatchReplay, tick: number): Record<string, number> {
  const heat: Record<string, number> = {}
  for (const record of match.ticks) {
    if (record.tick > tick) break
    for (const event of record.events) {
      if (event.event_type === 'move' || event.event_type === 'elimination') {
        heat[event.room] = (heat[event.room] ?? 0) + (event.event_type === 'elimination' ? 3 : 1)
      }
    }
    for (const sighting of record.sightings) heat[sighting.room] = (heat[sighting.room] ?? 0) + 1
  }
  return heat
}

function FeedEvent({ item }: { item: FeedItem }) {
  const labels = { sighting: 'SIGHT', move: 'MOVE', elimination: 'ELIM', task: 'TASK' }
  return (
    <>
      <div className="feed-event-top">
        <span className={`event-tag tag-${item.kind}`}>{labels[item.kind]}</span>
        <span>T{String(item.tick).padStart(3, '0')}</span>
      </div>
      <p>{item.text}</p><small>{item.room.toUpperCase()}</small>
    </>
  )
}

function BrainPanel({
  match, frame, tick,
}: {
  match: MatchReplay
  frame: ReplayFrame
  tick: number
}) {
  return (
    <motion.div
      className="brain-panel"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
    >
      <header><span>AGENT COGNITION SNAPSHOT</span><small>AT TICK {tick}</small></header>
      <div className="brain-grid">
        {frame.agents.map((agent) => {
          const knownCount = match.ticks
            .filter((record) => record.tick <= tick)
            .flatMap((record) => record.sightings)
            .filter((sighting) => sighting.observer_id === agent.agent_id).length
          return (
            <div className={`brain-agent ${agent.alive ? '' : 'is-dead'}`} key={agent.agent_id}>
              <i className={agent.role === 'Impostor' ? 'impostor' : 'crew'} />
              <span><b>{agent.agent_id}</b><small>{agent.alive ? `${agent.role} · ${agent.room}` : 'Eliminated'}</small></span>
              <strong>{knownCount}<small> SIGHT</small></strong>
            </div>
          )
        })}
      </div>
    </motion.div>
  )
}

function StaticSchematic({
  frame, onRoomSelect,
}: {
  frame: ReplayFrame
  onRoomSelect: (room: string) => void
}) {
  const byRoom = new Map<string, AgentFrame[]>()
  frame.agents.forEach((agent) => {
    const occupants = byRoom.get(agent.room) ?? []
    occupants.push(agent)
    byRoom.set(agent.room, occupants)
  })
  return (
    <svg className="fallback-map" viewBox="0 0 900 520" role="img" aria-label="Fallback 2D room schematic">
      <defs><pattern id="grid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M 18 0 L 0 0 0 18" fill="none" stroke="#173044" strokeWidth=".5" /></pattern></defs>
      <rect width="900" height="520" fill="url(#grid)" />
      {ROOM_GRAPH.map(({ from, to, weight }) => {
        const start = ROOM_POSITIONS[from]
        const end = ROOM_POSITIONS[to]
        const x = (start.x + end.x) / 2
        const y = (start.y + end.y) / 2
        return <g key={`${from}-${to}`}><line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="#31576b" strokeDasharray="5 6" strokeWidth="3" /><rect x={x - 14} y={y - 10} width="28" height="20" fill="#09131f" stroke="#31576b" /><text x={x} y={y + 4} textAnchor="middle" fill="#a8c1d0" fontSize="11">{weight}</text></g>
      })}
      {Object.entries(ROOM_POSITIONS).map(([room, position]) => {
        const agents = byRoom.get(room) ?? []
        return (
          <g key={room} className="fallback-room" onClick={() => onRoomSelect(room)} role="button" aria-label={`Inspect ${room}`}>
            <rect x={position.x - 78} y={position.y - 36} width="156" height="72" fill="#0b1a27" stroke="#286078" />
            <text x={position.x} y={position.y - 8} fill="#d5e7ee" textAnchor="middle" fontSize="13">{room}</text>
            <text x={position.x} y={position.y + 10} fill="#7293a5" textAnchor="middle" fontSize="9">{agents.filter((agent) => agent.alive).length} ACTIVE</text>
            {agents.map((agent, index) => (
              <circle key={agent.agent_id} cx={position.x + (index - (agents.length - 1) / 2) * 17} cy={position.y + 25} r="5" fill={!agent.alive ? '#687486' : agent.role === 'Impostor' ? '#F59E0B' : '#3B82F6'} />
            ))}
          </g>
        )
      })}
    </svg>
  )
}

interface BoundaryProps { children: ReactNode; fallback: ReactNode }
interface BoundaryState { failed: boolean }
class SceneErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }
  static getDerivedStateFromError(): BoundaryState { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('3D ship scene unavailable; using the 2D schematic.', error, info)
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}
