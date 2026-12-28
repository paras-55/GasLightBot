import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  Edges,
  Line,
  OrbitControls,
  RoundedBox,
  Sparkles,
  Text,
} from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import * as THREE from 'three'
import type {
  AgentFrame,
  MatchEvent,
  ReplayFrame,
  Sighting,
} from './types'

export type CameraPreset = 'iso' | 'top' | 'hero' | 'follow'

interface ShipSceneProps {
  frame: ReplayFrame
  previousFrame: ReplayFrame
  onRoomSelect: (room: string) => void
  onUnavailable: () => void
  cameraPreset: CameraPreset
  selectedRoom?: string
  tick?: number
  playing?: boolean
  currentEvents?: MatchEvent[]
  currentSightings?: Sighting[]
  selectedAgent?: string | null
  agentTrails?: Record<string, string[]>
  heatmap?: boolean
  brainView?: boolean
  roomHeat?: Record<string, number>
  onAgentSelect?: (agentId: string) => void
}

const ROOMS = {
  Cafeteria: new THREE.Vector3(-3.9, 0, -3.4),
  Lab: new THREE.Vector3(-6, 0, 1.1),
  Admin: new THREE.Vector3(0.1, 0, 0.5),
  Reactor: new THREE.Vector3(4, 0, 1.2),
  MedBay: new THREE.Vector3(-4.1, 0, 5.2),
} as const
type RoomName = keyof typeof ROOMS

const CONNECTIONS: { from: RoomName; to: RoomName; weight: number }[] = [
  { from: 'Cafeteria', to: 'Lab', weight: 2 },
  { from: 'Cafeteria', to: 'Admin', weight: 1 },
  { from: 'Lab', to: 'Reactor', weight: 3 },
  { from: 'Lab', to: 'MedBay', weight: 1 },
  { from: 'Admin', to: 'Reactor', weight: 2 },
  { from: 'Reactor', to: 'MedBay', weight: 2 },
]
const CREW_COLORS = ['#22D3EE', '#10B981', '#3B82F6', '#A78BFA']
const roomPosition = (room: string, height = 0.35) => {
  const point = ROOMS[room as RoomName] ?? ROOMS.Cafeteria
  return new THREE.Vector3(point.x, height, point.z)
}
const edgeKey = (a: string, b: string) => [a, b].sort().join('|')

export default function ShipScene(props: ShipSceneProps) {
  const {
    frame, previousFrame, onRoomSelect, onUnavailable, cameraPreset,
    selectedRoom = 'Cafeteria', tick = frame.tick, playing = false,
    currentEvents = [], currentSightings = [], selectedAgent = null,
    agentTrails = {}, heatmap = false, brainView = false, roomHeat = {}, onAgentSelect = () => {},
  } = props
  const activeEdges = useMemo(() => {
    const active = new Map<string, string>()
    for (const event of currentEvents) {
      if (event.event_type !== 'move' || !event.from_room) continue
      const movingAgent = frame.agents.find((agent) => agent.agent_id === event.agent_id)
      active.set(
        edgeKey(event.from_room, event.room),
        movingAgent?.role === 'Impostor' ? '#F59E0B' : '#22D3EE',
      )
    }
    return active
  }, [currentEvents, frame.agents])

  return (
    <Canvas
      className="ship-canvas"
      camera={{ position: [10, 9, 12], fov: 40, near: 0.1, far: 100 }}
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.setClearColor('#04070d', 1)
      }}
    >
      <ContextLossMonitor onUnavailable={onUnavailable} />
      <SceneAtmosphere />
      <CameraRig
        preset={cameraPreset}
        selectedRoom={selectedRoom}
        selectedAgent={frame.agents.find((agent) => agent.agent_id === selectedAgent)}
        tick={tick}
        playing={playing}
        hasElimination={currentEvents.some((event) => event.event_type === 'elimination')}
      />
      <ambientLight intensity={1.4} color="#c5eaff" />
      <hemisphereLight args={['#9adfff', '#101827', 1.45]} />
      <directionalLight position={[4, 11, 6]} intensity={2.2} color="#d7f4ff" />
      <pointLight position={[-4, 3, -3]} intensity={20} distance={11} color="#22D3EE" />
      <pointLight position={[4, 3, 1]} intensity={18} distance={10} color="#F59E0B" />
      <pointLight position={[-4, 2, 5]} intensity={13} distance={8} color="#3B82F6" />
      <ShipFloor />
      <RadarRing />
      <Sparkles count={145} scale={[25, 10, 25]} size={2} speed={0.16} opacity={0.48} color="#7dd3fc" />
      {CONNECTIONS.map((connection) => (
        <Corridor key={edgeKey(connection.from, connection.to)} {...connection}
          activeColor={activeEdges.get(edgeKey(connection.from, connection.to))} />
      ))}
      {(Object.keys(ROOMS) as RoomName[]).map((room) => {
        const occupants = frame.agents.filter((agent) => agent.room === room)
        return (
          <RoomModule
            key={room}
            room={room}
            occupants={occupants}
            selected={selectedRoom === room}
            heat={roomHeat[room] ?? 0}
            heatmap={heatmap}
            onClick={() => onRoomSelect(room)}
          />
        )
      })}
      {frame.agents.map((agent, index) => {
        const oldAgent = previousFrame.agents.find((item) => item.agent_id === agent.agent_id) ?? agent
        return (
          <AgentToken
            key={agent.agent_id}
            agent={agent}
            previousRoom={oldAgent.room}
            index={index}
            tick={tick}
            selected={selectedAgent === agent.agent_id}
            trail={agentTrails[agent.agent_id] ?? []}
            showImpostor={brainView && agent.role === 'Impostor'}
            onClick={() => onAgentSelect(agent.agent_id)}
          />
        )
      })}
      {currentSightings.map((sighting, index) => {
        const observer = frame.agents.find((agent) => agent.agent_id === sighting.observer_id)
        const seen = frame.agents.find((agent) => agent.agent_id === sighting.seen_agent_id)
        if (!observer || !seen) return null
        const observerIndex = frame.agents.indexOf(observer)
        const seenIndex = frame.agents.indexOf(seen)
        const start = roomPosition(observer.room, 0.95).add(new THREE.Vector3((observerIndex - 2) * 0.18, 0, (observerIndex - 2) * 0.18))
        const end = roomPosition(seen.room, 0.95).add(new THREE.Vector3((seenIndex - 2) * 0.18, 0, (seenIndex - 2) * 0.18))
        return <Line key={`${sighting.observer_id}-${sighting.seen_agent_id}-${index}`}
          points={[start, end]} color="#67e8f9" lineWidth={1.2} transparent opacity={0.72} />
      })}
      {currentEvents.filter((event) => event.event_type === 'elimination').map((event) => (
        <EliminationPulse key={`${event.tick}-${event.agent_id}-${event.target_agent_id}`}
          position={roomPosition(
            frame.agents.find((agent) => agent.agent_id === event.target_agent_id)?.room ?? event.room,
            0.4,
          )} />
      ))}
    </Canvas>
  )
}

function SceneAtmosphere() {
  return <fog attach="fog" args={['#07111d', 16, 34]} />
}

function ContextLossMonitor({ onUnavailable }: { onUnavailable: () => void }) {
  const { gl } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    const handleLost = (event: Event) => {
      event.preventDefault()
      onUnavailable()
    }
    const handleCreationError = () => onUnavailable()
    canvas.addEventListener('webglcontextlost', handleLost)
    canvas.addEventListener('webglcontextcreationerror', handleCreationError)
    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost)
      canvas.removeEventListener('webglcontextcreationerror', handleCreationError)
    }
  }, [gl, onUnavailable])
  return null
}

function ShipFloor() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.3, 0]}>
        <planeGeometry args={[34, 30]} />
        <meshBasicMaterial color="#07101b" transparent opacity={0.42} />
      </mesh>
      <gridHelper args={[28, 42, '#17415a', '#10283a']} position={[0, -0.27, 0]}>
        <lineBasicMaterial color="#16415b" transparent opacity={0.34} />
      </gridHelper>
    </group>
  )
}

function RadarRing() {
  const ring = useRef<THREE.Mesh>(null)
  useFrame((_, delta) => {
    if (ring.current) ring.current.rotation.z += delta * 0.045
  })
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[-0.8, -0.12, 0.6]}>
      <torusGeometry args={[8.25, 0.014, 8, 180]} />
      <meshBasicMaterial color="#22D3EE" transparent opacity={0.25} />
    </mesh>
  )
}

function Corridor({ from, to, weight, activeColor }: {
  from: RoomName
  to: RoomName
  weight: number
  activeColor?: string
}) {
  const pulse = useRef<THREE.Mesh>(null)
  const start = ROOMS[from].clone().setY(0.08)
  const end = ROOMS[to].clone().setY(0.08)
  const direction = end.clone().sub(start)
  const length = direction.length()
  const quaternion = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    direction.clone().normalize(),
  )
  const midpoint = start.clone().add(end).multiplyScalar(0.5)
  useFrame(({ clock }) => {
    const progress = (clock.elapsedTime * 0.19 + weight * 0.13) % 1
    pulse.current?.position.copy(start).lerp(end, progress).setY(0.12)
  })
  return (
    <group>
      <mesh position={midpoint} quaternion={quaternion}>
        <cylinderGeometry args={[0.16, 0.16, length, 12, 1, true]} />
        <meshStandardMaterial color="#0b2637" emissive="#0c6884" emissiveIntensity={0.42}
          transparent opacity={0.82} roughness={0.28} metalness={0.42} />
      </mesh>
      <mesh position={midpoint} quaternion={quaternion}>
        <cylinderGeometry args={[0.035, 0.035, length, 8]} />
        <meshBasicMaterial color="#1c5269" transparent opacity={0.75} />
      </mesh>
      {activeColor && (
        <mesh position={midpoint} quaternion={quaternion}>
          <cylinderGeometry args={[0.22, 0.22, length, 12, 1, true]} />
          <meshBasicMaterial color={activeColor} transparent opacity={0.19} side={THREE.DoubleSide} />
        </mesh>
      )}
      <mesh ref={pulse}>
        <sphereGeometry args={[activeColor ? 0.115 : 0.075, 12, 12]} />
        <meshBasicMaterial color={activeColor ?? '#67e8f9'} />
      </mesh>
      <Text position={[midpoint.x, 0.22, midpoint.z]} fontSize={0.2} color="#b4d4e5"
        outlineWidth={0.025} outlineColor="#07111d" anchorX="center" anchorY="middle">
        {String(weight)}
      </Text>
    </group>
  )
}

function RoomModule({ room, occupants, selected, heat, heatmap, onClick }: {
  room: RoomName
  occupants: AgentFrame[]
  selected: boolean
  heat: number
  heatmap: boolean
  onClick: () => void
}) {
  const point = ROOMS[room]
  const color = heatmap && heat > 0 ? new THREE.Color('#f97316').lerp(new THREE.Color('#ef4444'), Math.min(heat / 6, 0.78)) : new THREE.Color('#0b2030')
  const rim = selected ? '#f8fafc' : heatmap && heat > 0 ? '#fb923c' : '#22D3EE'
  return (
    <group position={[point.x, 0, point.z]}>
      <RoundedBox args={[2.8, 0.3, 2.15]} radius={0.12} smoothness={3} position={[0, 0.06, 0]}
        onClick={(event) => { event.stopPropagation(); onClick() }}>
        <meshStandardMaterial color={color} emissive={heatmap && heat > 0 ? '#9a3412' : '#07364a'}
          emissiveIntensity={heatmap ? Math.min(0.35 + heat * 0.12, 1.4) : 0.42}
          metalness={0.54} roughness={0.34} />
      </RoundedBox>
      <RoundedBox args={[2.86, 0.31, 2.21]} radius={0.13} smoothness={3} position={[0, 0.06, 0]}>
        <meshBasicMaterial color={rim} wireframe transparent opacity={selected ? 0.68 : 0.34} />
      </RoundedBox>
      <Edges scale={[2.78, 1, 2.12]} threshold={20} color={rim} />
      {[[-1.28, -0.96], [1.28, -0.96], [-1.28, 0.96], [1.28, 0.96]].map(([x, z]) => (
        <mesh key={`${x}-${z}`} position={[x, 0.65, z]}>
          <cylinderGeometry args={[0.035, 0.07, 1.15, 8]} />
          <meshStandardMaterial color={rim} emissive={rim} emissiveIntensity={1.8}
            transparent opacity={0.62} />
        </mesh>
      ))}
      <RoomProps room={room} />
      <Text position={[0, 1.54, 0]} fontSize={0.28} color="#e0f2fe" anchorX="center"
        outlineWidth={0.035} outlineColor="#06111c">
        {room}
      </Text>
      <Text position={[0, 1.25, 0]} fontSize={0.14} color="#67e8f9" anchorX="center"
        outlineWidth={0.02} outlineColor="#06111c">
        {`${occupants.filter((agent) => agent.alive).length} AGENT${occupants.filter((agent) => agent.alive).length === 1 ? '' : 'S'} / ${heat} SIGNAL`}
      </Text>
    </group>
  )
}

function RoomProps({ room }: { room: RoomName }) {
  const reactorCore = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (reactorCore.current) {
      reactorCore.current.rotation.x += 0.004
      reactorCore.current.rotation.y += 0.009
      const pulse = 0.78 + Math.sin(clock.elapsedTime * 2.1) * 0.16
      const material = reactorCore.current.material
      if (material instanceof THREE.MeshStandardMaterial) material.emissiveIntensity = pulse
    }
  })
  if (room === 'Cafeteria') return (
    <group position={[0, 0.29, 0]}>
      <mesh><cylinderGeometry args={[0.58, 0.64, 0.16, 32]} /><meshStandardMaterial color="#15374a" metalness={0.7} roughness={0.25} /></mesh>
      <mesh position={[0, -0.23, 0]}><cylinderGeometry args={[0.11, 0.16, 0.44, 16]} /><meshStandardMaterial color="#4b7284" /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
        <torusGeometry args={[0.84, 0.035, 8, 48]} /><meshBasicMaterial color="#22D3EE" />
      </mesh>
    </group>
  )
  if (room === 'Lab') return (
    <group position={[0, 0.63, 0]}>
      {[-0.7, 0, 0.7].map((x, index) => (
        <group key={x} position={[x, 0, index === 1 ? 0.25 : -0.1]}>
          <mesh><cylinderGeometry args={[0.22, 0.22, 0.95, 16]} /><meshStandardMaterial color="#143e55" emissive="#075985" emissiveIntensity={0.42} transparent opacity={0.83} /></mesh>
          <mesh position={[0, 0.48, 0]}><sphereGeometry args={[0.23, 16, 12]} /><meshStandardMaterial color="#67e8f9" emissive="#22D3EE" emissiveIntensity={1.5} /></mesh>
        </group>
      ))}
    </group>
  )
  if (room === 'Admin') return (
    <group position={[0, 0.38, 0]} rotation={[0, -0.14, 0]}>
      <mesh position={[0, 0.25, 0]} rotation={[-0.08, 0, 0]}>
        <boxGeometry args={[1.45, 0.13, 0.62]} /><meshStandardMaterial color="#254156" metalness={0.62} />
      </mesh>
      <mesh position={[0, 0.69, -0.18]} rotation={[-0.3, 0, 0]}>
        <boxGeometry args={[0.8, 0.5, 0.06]} /><meshStandardMaterial color="#0e7490" emissive="#22D3EE" emissiveIntensity={0.75} />
      </mesh>
    </group>
  )
  if (room === 'Reactor') return (
    <group position={[0, 0.82, 0]}>
      <mesh ref={reactorCore}>
        <torusGeometry args={[0.54, 0.1, 14, 40]} />
        <meshStandardMaterial color="#f59e0b" emissive="#f97316" emissiveIntensity={0.9} metalness={0.3} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0.3, 0]}>
        <torusGeometry args={[0.35, 0.045, 10, 36]} />
        <meshBasicMaterial color="#22D3EE" transparent opacity={0.85} />
      </mesh>
    </group>
  )
  return (
    <group position={[0, 0.42, 0]}>
      <mesh><boxGeometry args={[1.2, 0.22, 0.58]} /><meshStandardMaterial color="#193b50" emissive="#0e7490" emissiveIntensity={0.34} /></mesh>
      <mesh position={[0, 0.13, 0]}><boxGeometry args={[0.12, 0.035, 0.38]} /><meshBasicMaterial color="#67e8f9" /></mesh>
      <mesh position={[0, 0.86, -0.58]}><boxGeometry args={[0.12, 0.78, 0.12]} /><meshBasicMaterial color="#22D3EE" /></mesh>
      <mesh position={[0, 0.86, -0.58]}><boxGeometry args={[0.78, 0.12, 0.12]} /><meshBasicMaterial color="#22D3EE" /></mesh>
    </group>
  )
}

function AgentToken({ agent, previousRoom, index, tick, selected, trail, showImpostor, onClick }: {
  agent: AgentFrame
  previousRoom: string
  index: number
  tick: number
  selected: boolean
  trail: string[]
  showImpostor: boolean
  onClick: () => void
}) {
  const group = useRef<THREE.Group>(null)
  const elapsed = useRef(0)
  const crewColor = CREW_COLORS[index % CREW_COLORS.length]
  const color = agent.alive ? (agent.role === 'Impostor' ? '#EF4444' : crewColor) : '#82909d'
  const offset = (index - 2) * 0.18
  const from = roomPosition(previousRoom, 0.34).add(new THREE.Vector3(offset, 0, offset))
  const to = roomPosition(agent.room, 0.34).add(new THREE.Vector3(offset, 0, offset))
  useEffect(() => { elapsed.current = 0 }, [tick, agent.room])
  useFrame((_, delta) => {
    if (!group.current) return
    elapsed.current += delta
    const raw = Math.min(elapsed.current / 0.78, 1)
    const progress = raw * raw * (3 - 2 * raw)
    group.current.position.copy(from).lerp(to, progress)
    group.current.position.y += Math.sin(elapsed.current * 2.2 + index) * 0.045
    group.current.rotation.y = Math.sin(elapsed.current * 0.65 + index) * 0.06
    const pulse = 1 + Math.sin(elapsed.current * 3.4) * 0.04
    group.current.scale.setScalar(selected ? 1.18 : agent.alive ? pulse : 0.82)
  })
  const trailPoints = trail.filter((room) => room in ROOMS).map((room) => roomPosition(room, 0.1))
  return (
    <group>
      {selected && trailPoints.length > 1 && (
        <Line points={trailPoints} color={crewColor} lineWidth={1.4} transparent opacity={0.37} />
      )}
      <group ref={group} onClick={(event) => { event.stopPropagation(); onClick() }}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.27, 0]}>
          <torusGeometry args={[selected ? 0.42 : 0.31, 0.045, 8, 28]} />
          <meshBasicMaterial color={selected ? '#f8fafc' : color} transparent opacity={agent.alive ? 0.95 : 0.38} />
        </mesh>
        {showImpostor && agent.alive && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.22, 0]}>
            <torusGeometry args={[0.52, 0.022, 8, 30]} />
            <meshBasicMaterial color="#F59E0B" transparent opacity={0.75} />
          </mesh>
        )}
        <mesh position={[0, 0.34, 0]}>
          <capsuleGeometry args={[0.22, 0.38, 5, 10]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={agent.alive ? 0.65 : 0.05}
            transparent={!agent.alive} opacity={agent.alive ? 1 : 0.48} roughness={0.34} metalness={0.25} />
        </mesh>
        <mesh position={[0, 0.43, 0.19]} scale={[0.24, 0.095, 0.055]}>
          <sphereGeometry args={[1, 16, 12]} />
          <meshStandardMaterial color="#dffaff" emissive="#67e8f9" emissiveIntensity={0.42} roughness={0.17} />
        </mesh>
        <Text position={[0, 0.91, 0]} fontSize={0.18} color={agent.alive ? '#f0f9ff' : '#8995a2'}
          outlineWidth={0.025} outlineColor="#06111c" anchorX="center">
          {agent.agent_id}
        </Text>
        {!agent.alive && <Text position={[0, 0.45, 0.26]} fontSize={0.34} color="#ef4444" anchorX="center">×</Text>}
        {selected && <Sparkles count={12} scale={[0.9, 1, 0.9]} size={2} speed={0.25} color={color} />}
      </group>
    </group>
  )
}

function EliminationPulse({ position }: { position: THREE.Vector3 }) {
  const ring = useRef<THREE.Mesh>(null)
  const beacon = useRef<THREE.Mesh>(null)
  const age = useRef(0)
  useFrame((_, delta) => {
    age.current += delta
    const progress = Math.min(age.current / 1.15, 1)
    if (!ring.current) return
    ring.current.scale.setScalar(0.35 + progress * 2.4)
    const material = ring.current.material
    if (material instanceof THREE.MeshBasicMaterial) material.opacity = (1 - progress) * 0.9
    const beaconMaterial = beacon.current?.material
    if (beaconMaterial instanceof THREE.MeshStandardMaterial) beaconMaterial.emissiveIntensity = 0.8 + Math.sin(age.current * 12) * 0.65
  })
  return (
    <group position={position}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.6, 0.045, 10, 48]} />
        <meshBasicMaterial color="#EF4444" transparent opacity={0.9} />
      </mesh>
      <mesh ref={beacon} position={[0, 1.65, 0]}>
        <coneGeometry args={[0.13, 0.3, 8]} />
        <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={1.2} />
      </mesh>
      <pointLight position={[0, 1.65, 0]} color="#ef4444" intensity={3} distance={2.2} />
    </group>
  )
}

function CameraRig({ preset, selectedRoom, selectedAgent, tick, playing, hasElimination }: {
  preset: CameraPreset
  selectedRoom: string
  selectedAgent?: AgentFrame
  tick: number
  playing: boolean
  hasElimination: boolean
}) {
  const { camera, clock } = useThree()
  const cameraRef = useRef(camera)
  const controls = useRef<OrbitControlsImpl>(null)
  const interacting = useRef(false)
  const shakeAge = useRef(10)
  const target = useRef(new THREE.Vector3(-0.8, 0.4, 0.6))
  const cameraGoal = useRef(new THREE.Vector3(10, 8, 12))
  const offsetByPreset: Record<CameraPreset, THREE.Vector3> = {
    iso: new THREE.Vector3(10, 8, 12),
    top: new THREE.Vector3(0.1, 18, 0.6),
    hero: new THREE.Vector3(8.7, 6.4, 9.5),
    follow: new THREE.Vector3(5.4, 4.1, 6.1),
  }
  useEffect(() => {
    const control = controls.current
    if (!control) return
    const start = () => { interacting.current = true }
    const end = () => { interacting.current = false }
    control.addEventListener('start', start)
    control.addEventListener('end', end)
    return () => {
      control.removeEventListener('start', start)
      control.removeEventListener('end', end)
    }
  }, [])
  useEffect(() => {
    if (hasElimination) shakeAge.current = 0
  }, [tick, hasElimination])
  useFrame((_, delta) => {
    const focus = preset === 'follow' && selectedAgent
      ? roomPosition(selectedAgent.room, 0.45)
      : roomPosition(selectedRoom, 0.35)
    if (preset === 'hero') focus.set(-0.8, 0.4, 0.6)
    target.current.lerp(focus, Math.min(1, delta * 2.7))
    const cameraOffset = offsetByPreset[preset]
    cameraGoal.current.copy(target.current).add(cameraOffset)
    if (!interacting.current) {
      if (tick === 0 && !playing && preset !== 'follow') {
        cameraGoal.current.x += Math.sin(clock.elapsedTime * 0.12) * 0.22
        cameraGoal.current.z += Math.cos(clock.elapsedTime * 0.1) * 0.18
      }
      cameraRef.current.position.lerp(cameraGoal.current, Math.min(1, delta * 1.7))
      if (controls.current) controls.current.target.lerp(target.current, Math.min(1, delta * 2.7))
    }
    if (shakeAge.current < 0.5) {
      shakeAge.current += delta
      const strength = (1 - shakeAge.current / 0.5) * 0.045
      cameraRef.current.position.x += Math.sin(clock.elapsedTime * 37) * strength
      cameraRef.current.position.y += Math.cos(clock.elapsedTime * 42) * strength * 0.45
    }
    controls.current?.update()
  })
  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.075} minDistance={7}
    maxDistance={24} minPolarAngle={0.16} maxPolarAngle={Math.PI * 0.48} />
}
