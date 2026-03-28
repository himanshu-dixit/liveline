import React from 'react'
import { createRoot } from 'react-dom/client'
import { FlamegraphDemo } from './flamegraph-demo'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FlamegraphDemo />
  </React.StrictMode>
)
