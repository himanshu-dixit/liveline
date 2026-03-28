import type { CSSProperties } from 'react'

export interface FlamegraphNode {
  id: string
  name: string
  value: number
  children?: FlamegraphNode[]
  meta?: Record<string, unknown>
}

export interface FlamegraphFrame {
  id: string
  name: string
  value: number
  depth: number
  x: number
  y: number
  width: number
  height: number
}

export interface FlamegraphHover {
  frame: FlamegraphFrame
  node: FlamegraphNode
  percent: number
  clientX: number
  clientY: number
}

export interface FlamegraphInlineEvent {
  id: string
  label: string
  frameId?: string
  lane?: number
  color?: string
  kind?: string
  ts?: number
  meta?: Record<string, unknown>
}

export interface FlamegraphEventHover {
  event: FlamegraphInlineEvent
  frame: FlamegraphFrame | null
  clientX: number
  clientY: number
}

export interface FlamegraphLabelRenderContext {
  frame: FlamegraphFrame
  node: FlamegraphNode
  matched: boolean
}

export interface FlamegraphEventLabelRenderContext {
  event: FlamegraphInlineEvent
  frame: FlamegraphFrame | null
}

export interface FlamegraphTimelinePoint {
  value: number
  ts?: number
  label?: string
  eventCount?: number
}

export interface FlamegraphPalette {
  backgroundTop?: string
  backgroundBottom?: string
  border?: string
  borderRadius?: number
  labelColor?: string
  strokeColor?: string
  hoverStrokeColor?: string
  inactiveAlpha?: number
  frameRadius?: number
  frameInset?: number
  frameColor?: (name: string, active: boolean, matched: boolean) => string
}

export interface FlamegraphProps {
  data: FlamegraphNode
  zoomId?: string | null
  search?: string
  rowHeight?: number
  minLabelWidth?: number
  layoutMode?: 'icicle' | 'flame'
  showLabels?: boolean
  labelFont?: string
  labelRenderer?: (ctx: FlamegraphLabelRenderContext) => string | null | undefined
  events?: FlamegraphInlineEvent[]
  showEvents?: boolean
  eventFont?: string
  eventLabelRenderer?: (ctx: FlamegraphEventLabelRenderContext) => string | null | undefined
  timeline?: FlamegraphTimelinePoint[]
  timelineIndex?: number
  onTimelineIndexChange?: (index: number) => void
  showTimeline?: boolean
  timelineHeight?: number
  timelineColor?: string
  timelineActiveColor?: string
  palette?: FlamegraphPalette
  interactive?: boolean
  className?: string
  style?: CSSProperties
  onFrameClick?: (node: FlamegraphNode) => void
  onHover?: (hover: FlamegraphHover | null) => void
  onEventHover?: (hover: FlamegraphEventHover | null) => void
  onEventClick?: (event: FlamegraphInlineEvent) => void
}
