import { useEffect, useMemo, useRef, useState } from 'react'
import type { FlamegraphFrame, FlamegraphPalette, FlamegraphProps } from './flamegraph/types'
import { buildNodeIndex, findFrameAt, findNodeById, getTreeDepth, layoutFlamegraph } from './flamegraph/layout'

const MIN_CANVAS_WIDTH = 240
const DEFAULT_ROW_HEIGHT = 24
const DEFAULT_MIN_LABEL_WIDTH = 28
const DEFAULT_LABEL_FONT = '11px ui-monospace, SFMono-Regular, Menlo, Monaco, monospace'
const DEFAULT_EVENT_FONT = '10px ui-monospace, SFMono-Regular, Menlo, Monaco, monospace'
const DEFAULT_TIMELINE_HEIGHT = 56
const DEFAULT_TIMELINE_COLOR = 'rgba(255,255,255,0.55)'
const DEFAULT_TIMELINE_ACTIVE_COLOR = 'rgba(255,255,255,0.95)'
const DEFAULT_PALETTE: Required<Omit<FlamegraphPalette, 'frameColor'>> = {
  backgroundTop: '#151b27',
  backgroundBottom: '#101520',
  border: '#283047',
  borderRadius: 12,
  labelColor: '#f8fbff',
  strokeColor: 'rgba(255,255,255,0.14)',
  hoverStrokeColor: '#f8fbff',
  inactiveAlpha: 0.24,
  frameRadius: 3,
  frameInset: 0.5,
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2))
  if (r <= 0) {
    ctx.rect(x, y, width, height)
    return
  }
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

type EventAnchor = {
  event: NonNullable<FlamegraphProps['events']>[number]
  frame: FlamegraphFrame
  x: number
  y: number
  r: number
}

function hashHue(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) % 360
  return h
}

function frameColor(name: string, active: boolean, matched: boolean): string {
  const hue = hashHue(name)
  if (!active) return `hsl(${hue} 18% 20%)`
  if (matched) return `hsl(${hue} 82% 58%)`
  return `hsl(${hue} 62% 44%)`
}

function truncateByWidth(ctx: CanvasRenderingContext2D, label: string, maxWidth: number): string {
  if (maxWidth <= 8) return ''
  if (ctx.measureText(label).width <= maxWidth) return label
  const ellipsis = '…'
  let lo = 0
  let hi = label.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    const candidate = label.slice(0, mid) + ellipsis
    if (ctx.measureText(candidate).width <= maxWidth) lo = mid
    else hi = mid - 1
  }
  if (lo <= 1) return ''
  return label.slice(0, lo) + ellipsis
}

export function Flamegraph({
  data,
  zoomId,
  search = '',
  rowHeight = DEFAULT_ROW_HEIGHT,
  minLabelWidth = DEFAULT_MIN_LABEL_WIDTH,
  layoutMode = 'icicle',
  showLabels = true,
  labelFont = DEFAULT_LABEL_FONT,
  labelRenderer,
  events = [],
  showEvents = true,
  eventFont = DEFAULT_EVENT_FONT,
  eventLabelRenderer,
  timeline = [],
  timelineIndex = 0,
  onTimelineIndexChange,
  showTimeline = false,
  timelineHeight = DEFAULT_TIMELINE_HEIGHT,
  timelineColor = DEFAULT_TIMELINE_COLOR,
  timelineActiveColor = DEFAULT_TIMELINE_ACTIVE_COLOR,
  palette: paletteProp,
  interactive = true,
  className,
  style,
  onFrameClick,
  onHover,
  onEventHover,
  onEventClick,
}: FlamegraphProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [hoveredEventId, setHoveredEventId] = useState<string | null>(null)

  const zoomRoot = useMemo(() => {
    if (!zoomId) return data
    return findNodeById(data, zoomId) ?? data
  }, [data, zoomId])

  const width = Math.max(MIN_CANVAS_WIDTH, containerWidth || 0)
  const depth = useMemo(() => getTreeDepth(zoomRoot), [zoomRoot])
  const height = Math.max(120, depth * rowHeight + 8)
  const frames = useMemo(() => layoutFlamegraph(zoomRoot, width, rowHeight), [zoomRoot, width, rowHeight])
  const nodeIndex = useMemo(() => buildNodeIndex(zoomRoot), [zoomRoot])
  const query = search.trim().toLowerCase()
  const palette = useMemo(
    () => ({ ...DEFAULT_PALETTE, ...(paletteProp ?? {}) }),
    [paletteProp]
  )
  const inactiveAlpha = Math.max(0, Math.min(1, palette.inactiveAlpha))
  const frameRadius = Math.max(0, palette.frameRadius)
  const frameInset = Math.max(0, palette.frameInset)
  const hasTimeline = showTimeline && timeline.length > 0
  const timelineStripHeight = hasTimeline ? Math.max(36, timelineHeight) : 0
  const totalHeight = height + (hasTimeline ? timelineStripHeight + 8 : 0)
  const clampedTimelineIndex = Math.max(0, Math.min(timeline.length - 1, timelineIndex))
  const renderedFrames = useMemo(
    () =>
      frames.map((frame) => ({
        ...frame,
        y:
          layoutMode === 'flame'
            ? Math.max(0, height - (frame.depth + 1) * rowHeight + 1)
            : frame.y,
      })),
    [frames, layoutMode, height, rowHeight]
  )
  const timelineGraphPoints = useMemo(() => {
    if (!hasTimeline || timeline.length === 0) return ''
    let min = Number.POSITIVE_INFINITY
    let max = Number.NEGATIVE_INFINITY
    for (const p of timeline) {
      if (p.value < min) min = p.value
      if (p.value > max) max = p.value
    }
    const span = Math.max(1, max - min)
    return timeline
      .map((point, i) => {
        const x = timeline.length === 1 ? 0 : (i / (timeline.length - 1)) * 1000
        const y = 46 - ((point.value - min) / span) * 38
        return `${x},${y}`
      })
      .join(' ')
  }, [timeline, hasTimeline])
  const timelineEventMarkers = useMemo(() => {
    if (!hasTimeline || timeline.length === 0) return [] as Array<{ x: number; r: number }>
    const markers: Array<{ x: number; r: number }> = []
    for (let i = 0; i < timeline.length; i += 1) {
      const count = Math.max(0, timeline[i].eventCount ?? 0)
      if (count <= 0) continue
      const x = timeline.length === 1 ? 0 : (i / (timeline.length - 1)) * 1000
      markers.push({ x, r: Math.min(4, 1 + count) })
    }
    return markers
  }, [timeline, hasTimeline])
  const timelineCursorX = timeline.length <= 1 ? 0 : (clampedTimelineIndex / (timeline.length - 1)) * 1000
  const eventAnchors = useMemo(() => {
    if (!showEvents || events.length === 0) return [] as EventAnchor[]

    const frameMap = new Map<string, FlamegraphFrame>()
    for (const frame of renderedFrames) frameMap.set(frame.id, frame)

    const nextLaneByFrameId = new Map<string, number>()
    const anchors: EventAnchor[] = []
    for (const streamEvent of events) {
      if (!streamEvent.frameId) continue
      const frame = frameMap.get(streamEvent.frameId)
      if (!frame) continue

      const lane = streamEvent.lane ?? (nextLaneByFrameId.get(frame.id) ?? 0)
      if (streamEvent.lane == null) nextLaneByFrameId.set(frame.id, lane + 1)

      const xMin = frame.x + frameInset + 8
      const xMax = Math.max(xMin, frame.x + frame.width - frameInset - 8)
      const x = Math.min(xMax, xMin + lane * 10)
      const y = frame.y + frameInset + 8 + Math.floor(lane / 8) * 8
      anchors.push({
        event: streamEvent,
        frame,
        x,
        y,
        r: 4,
      })
    }
    return anchors
  }, [showEvents, events, renderedFrames, frameInset])

  useEffect(() => {
    const measure = () => {
      const next = containerRef.current?.clientWidth ?? 0
      if (next > 0) setContainerWidth(next)
    }
    measure()

    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      const ro = new ResizeObserver(() => measure())
      ro.observe(containerRef.current)
      return () => ro.disconnect()
    }

    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.max(1, window.devicePixelRatio || 1)
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const bg = ctx.createLinearGradient(0, 0, 0, height)
    bg.addColorStop(0, palette.backgroundTop)
    bg.addColorStop(1, palette.backgroundBottom)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, width, height)

    ctx.font = labelFont
    ctx.textBaseline = 'middle'

    for (const frame of renderedFrames) {
      const matched = query.length > 0 && frame.name.toLowerCase().includes(query)
      const active = query.length === 0 || matched
      const isHovered = hoveredId === frame.id
      const drawX = frame.x + frameInset
      const drawY = frame.y + frameInset
      const drawWidth = Math.max(1, frame.width - frameInset * 2)
      const drawHeight = Math.max(1, frame.height - frameInset * 2)

      ctx.globalAlpha = active ? 1 : inactiveAlpha
      ctx.fillStyle = palette.frameColor
        ? palette.frameColor(frame.name, active, matched)
        : frameColor(frame.name, active, matched)
      ctx.beginPath()
      roundedRectPath(ctx, drawX + 0.5, drawY + 0.5, drawWidth, drawHeight, frameRadius)
      ctx.fill()

      ctx.lineWidth = isHovered ? 1.4 : 1
      ctx.strokeStyle = isHovered ? palette.hoverStrokeColor : palette.strokeColor
      ctx.beginPath()
      roundedRectPath(ctx, drawX + 0.5, drawY + 0.5, drawWidth, drawHeight, frameRadius)
      ctx.stroke()

      if (showLabels && drawWidth > minLabelWidth) {
        const node = nodeIndex.get(frame.id)
        const baseLabel = node && labelRenderer
          ? labelRenderer({ frame, node, matched })
          : frame.name
        const labelText = baseLabel == null ? '' : String(baseLabel)
        const label = truncateByWidth(ctx, labelText, drawWidth - 8)
        if (label) {
          ctx.fillStyle = palette.labelColor
          ctx.fillText(label, drawX + 4, drawY + drawHeight / 2 + 0.5)
        }
      }
    }

    if (showEvents && eventAnchors.length > 0) {
      ctx.font = eventFont
      ctx.textBaseline = 'middle'

      for (const anchor of eventAnchors) {
        const isHoveredEvent = hoveredEventId === anchor.event.id
        const eventColor = anchor.event.color ?? '#f59e0b'
        const radius = anchor.r + (isHoveredEvent ? 1 : 0)

        ctx.globalAlpha = 0.96
        ctx.fillStyle = eventColor
        ctx.beginPath()
        ctx.arc(anchor.x, anchor.y, radius, 0, Math.PI * 2)
        ctx.fill()

        ctx.lineWidth = isHoveredEvent ? 1.6 : 1
        ctx.strokeStyle = isHoveredEvent ? '#ffffff' : 'rgba(0,0,0,0.45)'
        ctx.stroke()

        const maxLabelWidth = Math.max(
          0,
          anchor.frame.x + anchor.frame.width - frameInset - (anchor.x + radius + 6),
        )
        if (maxLabelWidth > 24) {
          const rawEventLabel = eventLabelRenderer
            ? eventLabelRenderer({ event: anchor.event, frame: anchor.frame })
            : anchor.event.label
          const label = truncateByWidth(
            ctx,
            rawEventLabel == null ? '' : String(rawEventLabel),
            maxLabelWidth,
          )
          if (label) {
            ctx.fillStyle = palette.labelColor
            ctx.fillText(label, anchor.x + radius + 4, anchor.y + 0.5)
          }
        }
      }
    }

    ctx.globalAlpha = 1
  }, [
    renderedFrames,
    width,
    height,
    query,
    hoveredId,
    hoveredEventId,
    minLabelWidth,
    palette,
    inactiveAlpha,
    frameRadius,
    frameInset,
    showLabels,
    labelFont,
    showEvents,
    eventAnchors,
    eventFont,
    nodeIndex,
    labelRenderer,
    eventLabelRenderer,
  ])

  const frameFromEvent = (event: React.MouseEvent<HTMLCanvasElement>): FlamegraphFrame | null => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const x = ((event.clientX - rect.left) / rect.width) * width
    const y = ((event.clientY - rect.top) / rect.height) * height
    return findFrameAt(renderedFrames, x, y)
  }
  const streamEventFromEvent = (event: React.MouseEvent<HTMLCanvasElement>): EventAnchor | null => {
    if (!showEvents || eventAnchors.length === 0) return null
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const x = ((event.clientX - rect.left) / rect.width) * width
    const y = ((event.clientY - rect.top) / rect.height) * height

    for (let i = eventAnchors.length - 1; i >= 0; i -= 1) {
      const anchor = eventAnchors[i]
      const dx = x - anchor.x
      const dy = y - anchor.y
      const hitRadius = anchor.r + 5
      if (dx * dx + dy * dy <= hitRadius * hitRadius) return anchor
    }
    return null
  }

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        position: 'relative',
        width: '100%',
        height: totalHeight,
        borderRadius: palette.borderRadius,
        border: `1px solid ${palette.border}`,
        overflow: 'hidden',
        background: `linear-gradient(180deg, ${palette.backgroundTop} 0%, ${palette.backgroundBottom} 100%)`,
        ...style,
      }}
    >
      {hasTimeline && (
        <div style={{ height: timelineStripHeight + 8, padding: '6px 8px 2px', borderBottom: `1px solid ${palette.border}` }}>
          <svg
            viewBox="0 0 1000 56"
            preserveAspectRatio="none"
            style={{ width: '100%', height: timelineStripHeight, display: 'block', cursor: onTimelineIndexChange ? 'pointer' : 'default' }}
            onClick={(event) => {
              if (!onTimelineIndexChange || timeline.length <= 1) return
              const rect = event.currentTarget.getBoundingClientRect()
              if (rect.width <= 0) return
              const ratio = (event.clientX - rect.left) / rect.width
              const next = Math.max(0, Math.min(timeline.length - 1, Math.round(ratio * (timeline.length - 1))))
              onTimelineIndexChange(next)
            }}
          >
            <polyline
              points={timelineGraphPoints}
              fill="none"
              stroke={timelineColor}
              strokeWidth={2}
            />
            {timelineEventMarkers.map((marker, idx) => (
              <circle
                key={`timeline-evt-${idx}`}
                cx={marker.x}
                cy={52}
                r={marker.r}
                fill={timelineColor}
                fillOpacity={0.85}
              />
            ))}
            <line
              x1={timelineCursorX}
              y1={4}
              x2={timelineCursorX}
              y2={52}
              stroke={timelineActiveColor}
              strokeWidth={1.6}
            />
          </svg>
        </div>
      )}
      <canvas
        ref={canvasRef}
        onMouseMove={(event) => {
          const streamEventHit = streamEventFromEvent(event)
          if (streamEventHit) {
            event.currentTarget.style.cursor = interactive ? 'pointer' : 'default'
            setHoveredEventId((prev) => (prev === streamEventHit.event.id ? prev : streamEventHit.event.id))
            setHoveredId((prev) => (prev === null ? prev : null))
            onHover?.(null)
            onEventHover?.({
              event: streamEventHit.event,
              frame: streamEventHit.frame,
              clientX: event.clientX,
              clientY: event.clientY,
            })
            return
          }

          setHoveredEventId((prev) => (prev === null ? prev : null))
          onEventHover?.(null)

          const frame = frameFromEvent(event)
          if (!frame) {
            event.currentTarget.style.cursor = 'default'
            setHoveredId((prev) => (prev === null ? prev : null))
            onHover?.(null)
            return
          }

          event.currentTarget.style.cursor = interactive ? 'pointer' : 'default'
          setHoveredId((prev) => (prev === frame.id ? prev : frame.id))
          const node = nodeIndex.get(frame.id)
          if (!node) {
            onHover?.(null)
            return
          }
          onHover?.({
            frame,
            node,
            percent: (frame.value / Math.max(1, zoomRoot.value)) * 100,
            clientX: event.clientX,
            clientY: event.clientY,
          })
        }}
        onMouseLeave={(event) => {
          event.currentTarget.style.cursor = 'default'
          setHoveredId((prev) => (prev === null ? prev : null))
          setHoveredEventId((prev) => (prev === null ? prev : null))
          onHover?.(null)
          onEventHover?.(null)
        }}
        onClick={(event) => {
          if (!interactive) return
          const streamEventHit = streamEventFromEvent(event)
          if (streamEventHit) {
            onEventClick?.(streamEventHit.event)
            return
          }
          const frame = frameFromEvent(event)
          if (!frame) return
          const node = nodeIndex.get(frame.id)
          if (node) onFrameClick?.(node)
        }}
      />
    </div>
  )
}
