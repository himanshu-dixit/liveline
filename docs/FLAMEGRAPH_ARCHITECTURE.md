# Flamegraph Architecture

## 1. Goal

Build an interactive flamegraph that lets users inspect hierarchical runtime cost with:

1. Hover details
2. Click-to-zoom
3. Breadcrumb navigation
4. Search highlight

## 2. Data contract

Use a tree model where each node represents a stack frame:

```ts
interface FlameNode {
  id: string
  name: string
  value: number // samples, time, or bytes
  meta?: {
    file?: string
    line?: number
    module?: string
  }
  children?: FlameNode[]
}
```

Rules:

1. `value` is inclusive (parent >= sum(children) usually).
2. `id` must be stable for UI state (hover, zoom, search).
3. Children order should be deterministic.

## 3. Rendering pipeline

1. Input parse
- Validate root and numeric values.
- Drop zero/negative frames (or normalize).

2. Layout
- Compute `x`, `width` from cumulative value ratios.
- Compute `y`, `height` from depth.
- Flatten into drawable frames for fast iteration.

3. Paint
- Draw rectangle per frame with deterministic color by function name.
- Draw text label only if frame width exceeds threshold.
- Apply search/hover/zoom styles.

4. Interaction
- `mousemove` -> hover frame lookup -> tooltip.
- `click` frame -> set clicked node as new root.
- breadcrumb click -> zoom out to ancestor.
- search query -> highlight matches and dim non-matches.

## 4. Component split

1. `FlamegraphDemo` (page-level state + controls)
- owns root tree, current zoom root, search, presets.

2. `layoutFlame(root, width, rowHeight)`
- pure function converting tree -> list of positioned frames.

3. `FrameLayer`
- absolute-positioned frame elements.

4. `TooltipLayer`
- hover details with value and percentage of current root.

## 5. Performance strategy

1. Use memoized layout (`useMemo`) keyed by root + dimensions.
2. Skip labels for tiny frames.
3. Keep interactions state-light (`hoveredId`, `searchQuery`, `zoomRootId`).
4. Keep color generation deterministic and O(1).

## 6. Demo (implemented)

A working interactive demo is available at:

1. `/Users/himanshu/Desktop/personal_exp/liveline/dev/flamegraph.html`
2. `/Users/himanshu/Desktop/personal_exp/liveline/dev/flamegraph-main.tsx`
3. `/Users/himanshu/Desktop/personal_exp/liveline/dev/flamegraph-demo.tsx`

Run:

```bash
npm --prefix dev run dev
```

Open:

1. `http://localhost:<port>/flamegraph.html`

Demo features:

1. Synthetic profile generation
2. Zoom in/out by clicking frames and breadcrumbs
3. Live search highlighting
4. Tooltip with absolute + percentage cost
5. Layout controls (depth, branching, row height)
6. Timeline controls (scrub, play/pause, speed, mini trend visualization)
7. Visualization controls (icicle/flame orientation, labels, roundness and inset styling)

## 7. Library structure (implemented)

The framegraph is now structured as reusable library code, not only demo-only rendering:

1. `/Users/himanshu/Desktop/personal_exp/liveline/src/Flamegraph.tsx`
- Canvas renderer + interaction handling (hover/click/search styles).

2. `/Users/himanshu/Desktop/personal_exp/liveline/src/flamegraph/types.ts`
- Public contracts (`FlamegraphNode`, `FlamegraphProps`, hover/frame shapes).

3. `/Users/himanshu/Desktop/personal_exp/liveline/src/flamegraph/layout.ts`
- Pure layout + lookup utilities (`layoutFlamegraph`, `findNodeById`, `findPathById`, `findFrameAt`).

4. `/Users/himanshu/Desktop/personal_exp/liveline/src/index.ts`
- Exports `Flamegraph` and framegraph types for consumers.

5. `/Users/himanshu/Desktop/personal_exp/liveline/dev/flamegraph-demo.tsx`
- Uses the exported `Flamegraph` component and keeps demo logic focused on synthetic data + controls.

## 8. Timeline support (implemented in demo)

Timeline is modeled as an array of profile snapshots:

1. `baseRoot` is generated once.
2. `evolveTree(baseRoot, tick)` produces deterministic value evolution over time while preserving tree shape.
3. Active snapshot index drives the current root passed into `Flamegraph`.
4. Playback uses an interval with configurable speed.
5. A mini SVG trend line provides fast time navigation.

## 9. Visualization support (component + demo)

`Flamegraph` now supports:

1. `layoutMode: 'icicle' | 'flame'`
2. `showLabels` and `labelFont`
3. Extended palette options including:
- `borderRadius`
- `frameRadius`
- `frameInset`
- custom frame color function
