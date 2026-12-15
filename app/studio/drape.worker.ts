/// <reference lib="webworker" />
import { displayPositions, drapedModel, setupDrape } from '@/lib/drape'
import { extractSurface } from '@/lib/drape/surface'
import type { GarmentSpec } from '@/lib/spec/schema'

/**
 * Runs the cloth simulation off the main thread. Messages out:
 * - start: the pieces laid out round the avatar, plus the avatar's skin
 * - frame: new positions for every piece, in order, while the cloth settles
 * - done: the settled garment with prints placed
 * A newer request cancels the one running.
 */
let current = 0

self.onmessage = (e: MessageEvent<{ id: number; key: string; spec: GarmentSpec }>) => {
  const { id, key, spec } = e.data
  current = id
  let job: ReturnType<typeof setupDrape>
  try {
    job = setupDrape(spec)
  } catch (err) {
    self.postMessage({ id, key, kind: 'error', message: String(err) })
    return
  }
  if (current !== id) return
  const skin = extractSurface(job.grid)
  const start = drapedModel(job)
  self.postMessage({ id, key, kind: 'start', model: { ...start, decals: [] }, skin }, [skin.positions.buffer, skin.normals.buffer, skin.indices.buffer])

  const sizes = job.meshes.map((m) => m.mesh.pts.length)
  let frame = 0
  const maxFrames = 170
  const tick = () => {
    if (current !== id) return
    const t0 = performance.now()
    let settled = false
    // About two frames' worth of work per tick keeps the animation moving.
    while (performance.now() - t0 < 28) {
      job.cloth.step()
      frame++
      if ((frame > 50 && job.cloth.meanSpeed() < 6) || frame >= maxFrames) {
        settled = true
        break
      }
    }
    const pos = new Float32Array(displayPositions(job))
    self.postMessage({ id, key, kind: 'frame', positions: pos, sizes }, [pos.buffer])
    if (settled) self.postMessage({ id, key, kind: 'done', model: drapedModel(job) })
    else setTimeout(tick, 0)
  }
  setTimeout(tick, 0)
}
