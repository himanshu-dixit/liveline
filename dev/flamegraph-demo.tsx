import React, { useEffect, useMemo, useState } from 'react'
import { Flamegraph } from '../src'
import type {
  FlamegraphEventHover,
  FlamegraphEventLabelRenderContext,
  FlamegraphHover,
  FlamegraphInlineEvent,
  FlamegraphLabelRenderContext,
  FlamegraphNode,
  FlamegraphPalette,
  FlamegraphTimelinePoint,
} from '../src'

const FN_NAMES = [
  'mainLoop',
  'renderFrame',
  'reconcileTree',
  'diffFiber',
  'commitWork',
  'fetchProfile',
  'decodePayload',
  'parseJSON',
  'applySelectors',
  'memoCacheGet',
  'gcSweep',
  'paintLayer',
  'layoutPass',
  'computeStyle',
  'serializeMetrics',
  'writeSocket',
  'decodeWasm',
  'queryDb',
  'mergeResults',
  'userlandHandler',
]

const STREAM_EVENT_PRESETS = [
  { label: 'GC spike', color: '#f59e0b', kind: 'runtime' },
  { label: 'deploy', color: '#22c55e', kind: 'release' },
  { label: 'cache miss', color: '#ef4444', kind: 'infra' },
  { label: 'IO burst', color: '#38bdf8', kind: 'network' },
  { label: 'trace sample', color: '#a78bfa', kind: 'trace' },
]

type DemoStylePreset = 'midnight' | 'sunset' | 'forest' | 'paper'
type LabelMode = 'default' | 'compact' | 'value'

type DemoStyleTokens = {
  pageBg: string
  text: string
  muted: string
  controlBg: string
  controlBorder: string
  inputBg: string
  inputBorder: string
  pillBg: string
  pillActiveBg: string
  pillBorder: string
  tooltipBg: string
  tooltipBorder: string
  palette: FlamegraphPalette
}

function hueFromName(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) % 360
  return h
}

const STYLE_PRESETS: Record<DemoStylePreset, DemoStyleTokens> = {
  midnight: {
    pageBg: '#0f1115',
    text: '#e6e8ee',
    muted: '#a9afbb',
    controlBg: '#131a2a',
    controlBorder: '#27314b',
    inputBg: '#131823',
    inputBorder: '#262f45',
    pillBg: '#1b2233',
    pillActiveBg: '#2d3b5e',
    pillBorder: '#314165',
    tooltipBg: '#0b0f19',
    tooltipBorder: '#2d3b5c',
    palette: {},
  },
  sunset: {
    pageBg: '#1a1210',
    text: '#f7ece8',
    muted: '#d4bcb4',
    controlBg: '#2a1b18',
    controlBorder: '#4b2e28',
    inputBg: '#241714',
    inputBorder: '#53342d',
    pillBg: '#35211d',
    pillActiveBg: '#5a342b',
    pillBorder: '#7a4739',
    tooltipBg: '#241512',
    tooltipBorder: '#6f4034',
    palette: {
      backgroundTop: '#2b1b18',
      backgroundBottom: '#1e1412',
      border: '#6f4034',
      strokeColor: 'rgba(255,220,208,0.22)',
      hoverStrokeColor: '#fff3ef',
      labelColor: '#fff1ec',
      frameColor: (name, active, matched) => {
        const hue = 12 + (hueFromName(name) % 36)
        if (!active) return `hsl(${hue} 22% 26%)`
        if (matched) return `hsl(${hue} 86% 60%)`
        return `hsl(${hue} 66% 46%)`
      },
    },
  },
  forest: {
    pageBg: '#0f1714',
    text: '#e8f3ee',
    muted: '#b2c8bf',
    controlBg: '#14211b',
    controlBorder: '#274436',
    inputBg: '#11201a',
    inputBorder: '#2f5743',
    pillBg: '#193027',
    pillActiveBg: '#27513f',
    pillBorder: '#2f624b',
    tooltipBg: '#102019',
    tooltipBorder: '#2f5d4a',
    palette: {
      backgroundTop: '#13221b',
      backgroundBottom: '#0f1a15',
      border: '#2f5d4a',
      strokeColor: 'rgba(225,255,239,0.22)',
      hoverStrokeColor: '#f0fff6',
      labelColor: '#ecfff4',
      frameColor: (name, active, matched) => {
        const hue = 104 + (hueFromName(name) % 54)
        if (!active) return `hsl(${hue} 20% 24%)`
        if (matched) return `hsl(${hue} 74% 58%)`
        return `hsl(${hue} 56% 40%)`
      },
    },
  },
  paper: {
    pageBg: '#f6f3ee',
    text: '#1f232b',
    muted: '#515863',
    controlBg: '#ebe6dd',
    controlBorder: '#d0c8ba',
    inputBg: '#f7f4ee',
    inputBorder: '#ccc3b5',
    pillBg: '#e4ddd0',
    pillActiveBg: '#d6ccbc',
    pillBorder: '#b9ae9f',
    tooltipBg: '#ffffff',
    tooltipBorder: '#c7beaf',
    palette: {
      backgroundTop: '#f3eee5',
      backgroundBottom: '#e8e1d3',
      border: '#b9ae9f',
      labelColor: '#1f232b',
      strokeColor: 'rgba(39,45,57,0.22)',
      hoverStrokeColor: '#10141b',
      inactiveAlpha: 0.28,
      frameColor: (name, active, matched) => {
        const hue = (hueFromName(name) + 15) % 360
        if (!active) return `hsl(${hue} 16% 73%)`
        if (matched) return `hsl(${hue} 72% 54%)`
        return `hsl(${hue} 48% 62%)`
      },
    },
  },
}

function pickName(seed: number) {
  return FN_NAMES[Math.abs(seed) % FN_NAMES.length]
}

function buildSyntheticTree(maxDepth: number, maxChildren: number, seed = 1): FlamegraphNode {
  let seq = 0
  function makeNode(depth: number, budget: number): FlamegraphNode {
    seq += 1
    const id = `${depth}-${seq}`
    const noise = ((seed * 9301 + seq * 49297) % 233280) / 233280
    const jitter = 0.7 + noise * 0.6
    const value = Math.max(1, Math.round(budget * jitter))

    if (depth >= maxDepth || budget < 5) {
      return { id, name: pickName(seq + seed), value, children: [] }
    }

    const rawChildCount = 1 + Math.floor(noise * maxChildren)
    const childCount = Math.max(1, Math.min(maxChildren, rawChildCount))
    const totalChildrenBudget = Math.max(1, Math.floor(value * (0.65 + noise * 0.2)))
    const base = Math.max(1, Math.floor(totalChildrenBudget / childCount))

    const children: FlamegraphNode[] = []
    let remaining = totalChildrenBudget
    for (let i = 0; i < childCount; i += 1) {
      const isLast = i === childCount - 1
      const chunk = isLast ? remaining : Math.max(1, Math.floor(base * (0.7 + ((i + 1) / childCount) * 0.4)))
      remaining -= chunk
      children.push(makeNode(depth + 1, chunk))
    }

    children.sort((a, b) => b.value - a.value)
    return { id, name: pickName(seq + seed), value, children }
  }

  return makeNode(0, 1000)
}

function findNode(root: FlamegraphNode, targetId: string): FlamegraphNode | null {
  if (root.id === targetId) return root
  const children = root.children ?? []
  for (const c of children) {
    const f = findNode(c, targetId)
    if (f) return f
  }
  return null
}

function findPath(root: FlamegraphNode, targetId: string): FlamegraphNode[] {
  const stack: FlamegraphNode[] = []
  function walk(node: FlamegraphNode): boolean {
    stack.push(node)
    if (node.id === targetId) return true
    const children = node.children ?? []
    for (const child of children) {
      if (walk(child)) return true
    }
    stack.pop()
    return false
  }
  return walk(root) ? [...stack] : [root]
}

function countNodes(node: FlamegraphNode): number {
  let total = 1
  const children = node.children ?? []
  for (const child of children) total += countNodes(child)
  return total
}

function countMatches(node: FlamegraphNode, query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return countNodes(node)
  let total = node.name.toLowerCase().includes(q) ? 1 : 0
  const children = node.children ?? []
  for (const child of children) total += countMatches(child, q)
  return total
}

function hashInt(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i += 1) h = ((h << 5) - h + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function collectNodes(root: FlamegraphNode): FlamegraphNode[] {
  const nodes: FlamegraphNode[] = []
  const stack: FlamegraphNode[] = [root]
  while (stack.length > 0) {
    const node = stack.pop() as FlamegraphNode
    nodes.push(node)
    const children = node.children ?? []
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i])
  }
  return nodes
}

function buildStreamEvents(root: FlamegraphNode, ts: number, seed: number): FlamegraphInlineEvent[] {
  const nodes = collectNodes(root)
  if (nodes.length === 0) return []

  const gate = hashInt(`event:${seed}:${ts}`)
  const eventCount = gate % 5 === 0 ? 3 : gate % 3 === 0 ? 2 : gate % 2 === 0 ? 1 : 0
  const events: FlamegraphInlineEvent[] = []

  for (let i = 0; i < eventCount; i += 1) {
    const nodeIdx = hashInt(`node:${seed}:${ts}:${i}`) % nodes.length
    const node = nodes[nodeIdx]
    const preset = STREAM_EVENT_PRESETS[hashInt(`preset:${node.id}:${ts}:${i}`) % STREAM_EVENT_PRESETS.length]
    events.push({
      id: `evt-${ts}-${i}-${node.id}`,
      label: preset.label,
      frameId: node.id,
      lane: i,
      color: preset.color,
      kind: preset.kind,
      ts,
      meta: { frameName: node.name },
    })
  }

  return events
}

function evolveTree(node: FlamegraphNode, tick: number): FlamegraphNode {
  const children = (node.children ?? []).map((child) => evolveTree(child, tick))
  let childSum = 0
  for (const c of children) childSum += c.value

  const phase = (hashInt(node.id + node.name) % 24) / 24
  const wave = 1 + Math.sin((tick / 10 + phase) * Math.PI * 2) * 0.28
  const drift = 1 + Math.cos((tick / 32 + phase) * Math.PI * 2) * 0.08
  const scaled = Math.max(1, Math.round(node.value * wave * drift))
  const value = Math.max(scaled, childSum + (children.length > 0 ? 1 : 0))
  return { ...node, value, children }
}

type TimelinePoint = {
  ts: number
  root: FlamegraphNode
  events: FlamegraphInlineEvent[]
}

export function FlamegraphDemo() {
  const [maxDepth, setMaxDepth] = useState(7)
  const [maxChildren, setMaxChildren] = useState(4)
  const [rowHeight, setRowHeight] = useState(24)
  const [labelMode, setLabelMode] = useState<LabelMode>('default')
  const [layoutMode, setLayoutMode] = useState<'icicle' | 'flame'>('icicle')
  const [showLabels, setShowLabels] = useState(true)
  const [showEvents, setShowEvents] = useState(true)
  const [containerRadius, setContainerRadius] = useState(12)
  const [frameRadius, setFrameRadius] = useState(3)
  const [frameInset, setFrameInset] = useState(0.5)
  const [seed, setSeed] = useState(1)
  const [search, setSearch] = useState('')
  const [stylePreset, setStylePreset] = useState<DemoStylePreset>('midnight')
  const [zoomRootId, setZoomRootId] = useState<string | null>(null)
  const [timelineIndex, setTimelineIndex] = useState(0)
  const [timelineLength, setTimelineLength] = useState(48)
  const [playing, setPlaying] = useState(false)
  const [playbackMs, setPlaybackMs] = useState(240)
  const [hover, setHover] = useState<FlamegraphHover | null>(null)
  const [eventHover, setEventHover] = useState<FlamegraphEventHover | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<FlamegraphInlineEvent | null>(null)

  const baseRoot = useMemo(() => buildSyntheticTree(maxDepth, maxChildren, seed), [maxDepth, maxChildren, seed])
  const timeline = useMemo<TimelinePoint[]>(() => {
    const points: TimelinePoint[] = []
    const length = Math.max(8, timelineLength)
    for (let i = 0; i < length; i += 1) {
      const tickRoot = evolveTree(baseRoot, i)
      points.push({
        ts: i,
        root: tickRoot,
        events: buildStreamEvents(tickRoot, i, seed),
      })
    }
    return points
  }, [baseRoot, timelineLength, seed])

  useEffect(() => {
    if (timelineIndex >= timeline.length) setTimelineIndex(Math.max(0, timeline.length - 1))
  }, [timeline.length, timelineIndex])

  useEffect(() => {
    if (!playing || timeline.length <= 1) return
    const timer = window.setInterval(() => {
      setTimelineIndex((prev) => (prev + 1) % timeline.length)
    }, playbackMs)
    return () => window.clearInterval(timer)
  }, [playing, playbackMs, timeline.length])

  useEffect(() => {
    if (!showEvents) {
      setEventHover(null)
      setSelectedEvent(null)
    }
  }, [showEvents])

  const currentTimelinePoint = timeline[Math.min(timelineIndex, Math.max(0, timeline.length - 1))]
  const root = currentTimelinePoint?.root ?? baseRoot
  const currentEvents = currentTimelinePoint?.events ?? []
  const zoomRoot = useMemo(() => {
    if (!zoomRootId) return root
    return findNode(root, zoomRootId) ?? root
  }, [root, zoomRootId])

  const breadcrumbs = useMemo(() => findPath(root, zoomRoot.id), [root, zoomRoot.id])
  const visibleFrames = useMemo(() => countNodes(zoomRoot), [zoomRoot])
  const matchingCount = useMemo(() => countMatches(zoomRoot, search), [zoomRoot, search])
  const tokens = STYLE_PRESETS[stylePreset]
  const palette = useMemo(
    () => ({
      ...tokens.palette,
      borderRadius: containerRadius,
      frameRadius,
      frameInset,
    }),
    [tokens.palette, containerRadius, frameRadius, frameInset]
  )
  const recentEvents = useMemo(() => {
    const collected: FlamegraphInlineEvent[] = []
    const from = Math.max(0, timelineIndex - 12)
    for (let i = from; i <= timelineIndex; i += 1) {
      const eventsAtTick = timeline[i]?.events ?? []
      for (const evt of eventsAtTick) collected.push(evt)
    }
    return collected.slice(-8).reverse()
  }, [timeline, timelineIndex])
  const timelineSeries = useMemo<FlamegraphTimelinePoint[]>(
    () =>
      timeline.map((point) => ({
        value: point.root.value,
        ts: point.ts,
        eventCount: point.events.length,
      })),
    [timeline]
  )
  const labelRenderer = useMemo(
    () => (ctx: FlamegraphLabelRenderContext) => {
      if (labelMode === 'compact') return ctx.node.name.slice(0, 3).toUpperCase()
      if (labelMode === 'value') return `${ctx.node.name} (${ctx.node.value})`
      return ctx.node.name
    },
    [labelMode]
  )
  const eventLabelRenderer = useMemo(
    () => (ctx: FlamegraphEventLabelRenderContext) => {
      if (labelMode === 'compact') return ctx.event.label.slice(0, 3).toUpperCase()
      if (labelMode === 'value') return `${ctx.event.label}@${ctx.event.ts ?? '-'}`
      return ctx.event.label
    },
    [labelMode]
  )
  const timelineColor = tokens.text

  return (
    <div style={{ minHeight: '100vh', background: tokens.pageBg, color: tokens.text, padding: 24, transition: 'background 180ms ease, color 180ms ease' }}>
      <div style={{ maxWidth: 1260, margin: '0 auto' }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Flamegraph Canvas Demo</h1>
        <p style={{ fontSize: 13, color: tokens.muted, marginBottom: 16 }}>
          Structured component build: framegraph is rendered inside canvas and consumed from the library export.
        </p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <Ctl label="Style" tokens={tokens}>
            {Object.keys(STYLE_PRESETS).map((preset) => {
              const p = preset as DemoStylePreset
              return (
                <button key={p} onClick={() => setStylePreset(p)} style={btnStyle(tokens, stylePreset === p)}>
                  {p}
                </button>
              )
            })}
          </Ctl>
          <Ctl label="Depth" tokens={tokens}>
            <input type="range" min={3} max={12} value={maxDepth} onChange={(e) => setMaxDepth(Number(e.target.value))} />
            <span>{maxDepth}</span>
          </Ctl>
          <Ctl label="Branching" tokens={tokens}>
            <input type="range" min={2} max={7} value={maxChildren} onChange={(e) => setMaxChildren(Number(e.target.value))} />
            <span>{maxChildren}</span>
          </Ctl>
          <Ctl label="Row height" tokens={tokens}>
            <input type="range" min={18} max={36} value={rowHeight} onChange={(e) => setRowHeight(Number(e.target.value))} />
            <span>{rowHeight}</span>
          </Ctl>
          <Ctl label="View" tokens={tokens}>
            <button onClick={() => setLayoutMode('icicle')} style={btnStyle(tokens, layoutMode === 'icicle')}>Icicle</button>
            <button onClick={() => setLayoutMode('flame')} style={btnStyle(tokens, layoutMode === 'flame')}>Flame</button>
          </Ctl>
          <Ctl label="Labels" tokens={tokens}>
            <button onClick={() => setShowLabels((v) => !v)} style={btnStyle(tokens, showLabels)}>
              {showLabels ? 'On' : 'Off'}
            </button>
          </Ctl>
          <Ctl label="Label mode" tokens={tokens}>
            <button onClick={() => setLabelMode('default')} style={btnStyle(tokens, labelMode === 'default')}>Default</button>
            <button onClick={() => setLabelMode('compact')} style={btnStyle(tokens, labelMode === 'compact')}>Compact</button>
            <button onClick={() => setLabelMode('value')} style={btnStyle(tokens, labelMode === 'value')}>Value</button>
          </Ctl>
          <Ctl label="Events" tokens={tokens}>
            <button onClick={() => setShowEvents((v) => !v)} style={btnStyle(tokens, showEvents)}>
              {showEvents ? 'On' : 'Off'}
            </button>
          </Ctl>
          <Ctl label="Container radius" tokens={tokens}>
            <input type="range" min={0} max={28} value={containerRadius} onChange={(e) => setContainerRadius(Number(e.target.value))} />
            <span>{containerRadius}</span>
          </Ctl>
          <Ctl label="Frame radius" tokens={tokens}>
            <input type="range" min={0} max={16} value={frameRadius} onChange={(e) => setFrameRadius(Number(e.target.value))} />
            <span>{frameRadius}</span>
          </Ctl>
          <Ctl label="Frame inset" tokens={tokens}>
            <input type="range" min={0} max={2} step={0.1} value={frameInset} onChange={(e) => setFrameInset(Number(e.target.value))} />
            <span>{frameInset.toFixed(1)}</span>
          </Ctl>
          <button onClick={() => setSeed((s) => s + 1)} style={btnStyle(tokens, false)}>Regenerate</button>
          <button onClick={() => setPlaying((v) => !v)} style={btnStyle(tokens, playing)}>
            {playing ? 'Pause timeline' : 'Play timeline'}
          </button>
          <button onClick={() => setZoomRootId(null)} style={btnStyle(tokens, false)}>Reset zoom</button>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search frame name"
            style={{
              background: tokens.inputBg,
              border: `1px solid ${tokens.inputBorder}`,
              color: tokens.text,
              borderRadius: 8,
              padding: '6px 10px',
              minWidth: 220,
            }}
          />
          <Ctl label="Timeline size" tokens={tokens}>
            <input type="range" min={16} max={120} step={4} value={timelineLength} onChange={(e) => setTimelineLength(Number(e.target.value))} />
            <span>{timelineLength}</span>
          </Ctl>
          <Ctl label="Timeline speed" tokens={tokens}>
            <input type="range" min={80} max={1000} step={20} value={playbackMs} onChange={(e) => setPlaybackMs(Number(e.target.value))} />
            <span>{playbackMs}ms</span>
          </Ctl>
        </div>

        <div style={{ fontSize: 12, color: tokens.muted, marginBottom: 10 }}>
          Visible frames: {visibleFrames} · Matches: {matchingCount} · Events: {currentEvents.length} · Timeline: {timelineIndex + 1}/{timeline.length}
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10, fontSize: 12 }}>
          {breadcrumbs.map((b, i) => (
            <button
              key={b.id}
              onClick={() => setZoomRootId(i === 0 ? null : b.id)}
              style={{
                background: i === breadcrumbs.length - 1 ? tokens.pillActiveBg : tokens.pillBg,
                color: tokens.text,
                border: `1px solid ${tokens.pillBorder}`,
                borderRadius: 999,
                padding: '4px 10px',
                cursor: 'pointer',
              }}
            >
              {b.name}
            </button>
          ))}
        </div>

        <Flamegraph
          data={root}
          zoomId={zoomRootId}
          search={search}
          rowHeight={rowHeight}
          layoutMode={layoutMode}
          showLabels={showLabels}
          labelRenderer={labelRenderer}
          events={showEvents ? currentEvents : []}
          showEvents={showEvents}
          eventLabelRenderer={eventLabelRenderer}
          showTimeline
          timeline={timelineSeries}
          timelineIndex={timelineIndex}
          onTimelineIndexChange={setTimelineIndex}
          timelineHeight={56}
          timelineColor={timelineColor}
          timelineActiveColor={tokens.text}
          palette={palette}
          onFrameClick={(node) => setZoomRootId(node.id)}
          onHover={setHover}
          onEventHover={setEventHover}
          onEventClick={(evt) => setSelectedEvent(evt)}
        />

        <div
          style={{
            marginTop: 10,
            border: `1px solid ${tokens.controlBorder}`,
            background: tokens.controlBg,
            borderRadius: 10,
            padding: 10,
            fontSize: 12,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Recent stream events</div>
          {recentEvents.length === 0 && (
            <div style={{ color: tokens.muted }}>No events in current window.</div>
          )}
          {recentEvents.map((evt) => (
            <div key={evt.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: evt.color ?? tokens.text,
                  display: 'inline-block',
                }}
              />
              <span style={{ color: tokens.text }}>{evt.label}</span>
              <span style={{ color: tokens.muted }}>
                t={evt.ts ?? '-'} {typeof evt.meta?.frameName === 'string' ? `· ${evt.meta.frameName}` : ''}
              </span>
            </div>
          ))}
          {selectedEvent && (
            <div style={{ marginTop: 6, color: tokens.muted }}>
              Selected: <span style={{ color: tokens.text }}>{selectedEvent.label}</span> at t={selectedEvent.ts ?? '-'}
            </div>
          )}
        </div>

        {eventHover && (
          <div
            style={{
              position: 'fixed',
              left: eventHover.clientX + 10,
              top: eventHover.clientY + 10,
              background: tokens.tooltipBg,
              border: `1px solid ${tokens.tooltipBorder}`,
              color: tokens.text,
              borderRadius: 8,
              padding: '8px 10px',
              fontSize: 12,
              pointerEvents: 'none',
              zIndex: 1000,
              minWidth: 200,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{eventHover.event.label}</div>
            <div>Type: {eventHover.event.kind ?? 'event'}</div>
            <div>Tick: {eventHover.event.ts ?? '-'}</div>
            <div>Frame: {eventHover.frame?.name ?? String(eventHover.event.meta?.frameName ?? '-')}</div>
          </div>
        )}

        {hover && (
          <div
            style={{
              position: 'fixed',
              left: hover.clientX + 10,
              top: hover.clientY + 10,
              background: tokens.tooltipBg,
              border: `1px solid ${tokens.tooltipBorder}`,
              color: tokens.text,
              borderRadius: 8,
              padding: '8px 10px',
              fontSize: 12,
              pointerEvents: 'none',
              zIndex: 999,
              minWidth: 180,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}>{hover.node.name}</div>
            <div>Value: {hover.node.value}</div>
            <div>Share: {hover.percent.toFixed(2)}%</div>
            <div>Depth: {hover.frame.depth}</div>
          </div>
        )}
      </div>
    </div>
  )
}

function Ctl({ label, tokens, children }: { label: string; tokens: DemoStyleTokens; children: React.ReactNode }) {
  return (
    <label
      style={{
        display: 'inline-flex',
        gap: 6,
        alignItems: 'center',
        fontSize: 12,
        color: tokens.text,
        background: tokens.controlBg,
        border: `1px solid ${tokens.controlBorder}`,
        borderRadius: 8,
        padding: '6px 8px',
      }}
    >
      <span>{label}</span>
      {children}
    </label>
  )
}

function btnStyle(tokens: DemoStyleTokens, active: boolean): React.CSSProperties {
  return {
  background: active ? tokens.pillActiveBg : tokens.pillBg,
  border: `1px solid ${tokens.pillBorder}`,
  color: tokens.text,
  borderRadius: 8,
  padding: '6px 10px',
  cursor: 'pointer',
  fontSize: 12,
  }
}
