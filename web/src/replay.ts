import type {
  AgentFrame,
  MatchReplay,
  ReplayFrame,
} from './types'

export interface FeedItem {
  id: string
  tick: number
  kind: 'sighting' | 'move' | 'elimination' | 'task'
  text: string
  room: string
}

export function buildReplayFrames(match: MatchReplay): ReplayFrame[] {
  let agents: AgentFrame[] = match.initial_agents.map((agent) => ({
    ...agent,
    alive: true,
  }))
  const frames: ReplayFrame[] = [{ tick: 0, agents }]

  for (const tickRecord of match.ticks) {
    agents = agents.map((agent) => ({ ...agent }))
    for (const event of tickRecord.events) {
      const movingAgent = agents.find((agent) => agent.agent_id === event.agent_id)
      if (event.event_type === 'move' && movingAgent) {
        movingAgent.room = event.room
      }
      if (event.event_type === 'elimination' && event.target_agent_id) {
        const eliminatedAgent = agents.find(
          (agent) => agent.agent_id === event.target_agent_id,
        )
        if (eliminatedAgent) {
          eliminatedAgent.alive = false
          eliminatedAgent.room = event.room
        }
      }
    }
    frames.push({ tick: tickRecord.tick, agents })
  }
  return frames
}

export function buildFeedItems(match: MatchReplay, throughTick: number): FeedItem[] {
  const items: FeedItem[] = []
  for (const tickRecord of match.ticks) {
    if (tickRecord.tick > throughTick) break
    for (const event of tickRecord.events) {
      if (event.event_type === 'move') {
        items.push({
          id: `move-${tickRecord.tick}-${event.agent_id}`,
          tick: tickRecord.tick,
          kind: 'move',
          text: `${event.agent_id} moved from ${event.from_room ?? '—'}`,
          room: event.room,
        })
      } else if (event.event_type === 'elimination') {
        items.push({
          id: `elim-${tickRecord.tick}-${event.agent_id}-${event.target_agent_id}`,
          tick: tickRecord.tick,
          kind: 'elimination',
          text: `${event.agent_id} eliminated ${event.target_agent_id ?? 'a crewmate'}`,
          room: event.room,
        })
      } else if (event.event_type === 'task_completed') {
        items.push({
          id: `task-${tickRecord.tick}-${event.agent_id}`,
          tick: tickRecord.tick,
          kind: 'task',
          text: `${event.agent_id} completed a task`,
          room: event.room,
        })
      }
    }
    for (const sighting of tickRecord.sightings) {
      items.push({
        id: `sighting-${tickRecord.tick}-${sighting.observer_id}-${sighting.seen_agent_id}`,
        tick: tickRecord.tick,
        kind: 'sighting',
        text: `${sighting.observer_id} spotted ${sighting.seen_agent_id}`,
        room: sighting.room,
      })
    }
  }
  return items.sort((left, right) => right.tick - left.tick)
}
