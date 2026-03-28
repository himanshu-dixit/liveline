# Flamegraph

Canvas-based interactive flamegraph component for React.

## Features

1. Canvas rendering for large trees
2. Hover tooltips
3. Click-to-zoom
4. Search highlighting
5. Icicle and flame orientations
6. Palette + roundness styling controls
7. Timeline-ready demo in `dev/flamegraph-demo.tsx`

## Quick Start

```tsx
import { Flamegraph } from 'liveline'
import type { FlamegraphNode } from 'liveline'

const data: FlamegraphNode = {
  id: 'root',
  name: 'root',
  value: 100,
  children: [
    { id: 'a', name: 'parse', value: 45, children: [] },
    { id: 'b', name: 'render', value: 55, children: [] },
  ],
}

export function Example() {
  return <Flamegraph data={data} />
}
```

## Demo

Run:

```bash
npm --prefix dev run dev
```

Open:

1. `http://localhost:5173/`
2. `http://localhost:5173/flamegraph.html`

