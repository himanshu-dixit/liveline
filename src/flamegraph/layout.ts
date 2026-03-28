import type { FlamegraphFrame, FlamegraphNode } from './types'

export function findNodeById(root: FlamegraphNode, id: string): FlamegraphNode | null {
  if (root.id === id) return root
  const children = root.children ?? []
  for (const child of children) {
    const found = findNodeById(child, id)
    if (found) return found
  }
  return null
}

export function findPathById(root: FlamegraphNode, id: string): FlamegraphNode[] {
  const stack: FlamegraphNode[] = []
  function walk(node: FlamegraphNode): boolean {
    stack.push(node)
    if (node.id === id) return true
    const children = node.children ?? []
    for (const child of children) {
      if (walk(child)) return true
    }
    stack.pop()
    return false
  }
  return walk(root) ? [...stack] : [root]
}

export function getTreeDepth(node: FlamegraphNode): number {
  const children = node.children ?? []
  if (children.length === 0) return 1
  let maxDepth = 0
  for (const child of children) {
    maxDepth = Math.max(maxDepth, getTreeDepth(child))
  }
  return 1 + maxDepth
}

export function countNodes(node: FlamegraphNode): number {
  let total = 1
  const children = node.children ?? []
  for (const child of children) total += countNodes(child)
  return total
}

export function buildNodeIndex(root: FlamegraphNode): Map<string, FlamegraphNode> {
  const map = new Map<string, FlamegraphNode>()
  const stack = [root]
  while (stack.length > 0) {
    const node = stack.pop() as FlamegraphNode
    map.set(node.id, node)
    const children = node.children ?? []
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i])
  }
  return map
}

export function layoutFlamegraph(root: FlamegraphNode, width: number, rowHeight: number): FlamegraphFrame[] {
  const frames: FlamegraphFrame[] = []
  const w = Math.max(1, width)

  function walk(node: FlamegraphNode, x: number, nodeWidth: number, depth: number) {
    frames.push({
      id: node.id,
      name: node.name,
      value: node.value,
      depth,
      x,
      y: depth * rowHeight,
      width: nodeWidth,
      height: rowHeight - 2,
    })

    const children = (node.children ?? []).filter((c) => c.value > 0)
    if (children.length === 0) return

    let childTotal = 0
    for (const child of children) childTotal += child.value
    if (childTotal <= 0) return

    let cursor = x
    for (const child of children) {
      const childWidth = (nodeWidth * child.value) / childTotal
      walk(child, cursor, childWidth, depth + 1)
      cursor += childWidth
    }
  }

  walk(root, 0, w, 0)
  return frames
}

export function findFrameAt(frames: FlamegraphFrame[], x: number, y: number): FlamegraphFrame | null {
  for (let i = frames.length - 1; i >= 0; i -= 1) {
    const f = frames[i]
    if (x >= f.x && x <= f.x + f.width && y >= f.y && y <= f.y + f.height) return f
  }
  return null
}

