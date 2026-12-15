import { type DistanceGrid, sample } from './body'

/**
 * The avatar's skin as a triangle mesh, pulled from its distance grid with marching
 * tetrahedra. Vertices on the same grid edge are shared, so the mesh shades smoothly.
 */
export interface SurfaceMesh {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
}

// Six tetrahedra around the cube diagonal 0-7. Corners: bit 0 = x, bit 1 = y, bit 2 = z.
const TETS = [
  [0, 1, 3, 7],
  [0, 3, 2, 7],
  [0, 2, 6, 7],
  [0, 6, 4, 7],
  [0, 4, 5, 7],
  [0, 5, 1, 7],
]

export function extractSurface(g: DistanceGrid, iso = 0): SurfaceMesh {
  const { nx, ny, nz, data, cell, min } = g
  const idx = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const pos: number[] = []
  const nrm: number[] = []
  const tri: number[] = []
  const verts = new Map<number, number>()
  const total = nx * ny * nz
  const gr = [0, 0, 0]
  const vertex = (a: number, b: number) => {
    const lo = Math.min(a, b)
    const hi = Math.max(a, b)
    const key = lo * total + hi
    const hit = verts.get(key)
    if (hit !== undefined) return hit
    const da = data[a] - iso
    const db = data[b] - iso
    const t = da / (da - db)
    const ax = a % nx
    const ay = Math.floor(a / nx) % ny
    const az = Math.floor(a / (nx * ny))
    const bx = b % nx
    const by = Math.floor(b / nx) % ny
    const bz = Math.floor(b / (nx * ny))
    const x = min[0] + (ax + (bx - ax) * t) * cell
    const y = min[1] + (ay + (by - ay) * t) * cell
    const z = min[2] + (az + (bz - az) * t) * cell
    sample(g, x, y, z, gr)
    const id = pos.length / 3
    pos.push(x, y, z)
    nrm.push(gr[0], gr[1], gr[2])
    verts.set(key, id)
    return id
  }
  const c = new Array<number>(8)
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0
        for (let q = 0; q < 8; q++) {
          c[q] = idx(i + (q & 1), j + ((q >> 1) & 1), k + ((q >> 2) & 1))
          if (data[c[q]] < iso) inside++
        }
        if (inside === 0 || inside === 8) continue
        for (const t of TETS) {
          const v = t.map((q) => c[q])
          const ins = v.filter((p) => data[p] < iso)
          const out = v.filter((p) => data[p] >= iso)
          if (ins.length === 0 || ins.length === 4) continue
          // Orient each triangle so it faces out of the body.
          const emit = (a: number, b: number, d: number) => {
            const pa = [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]]
            const pb = [pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]]
            const pd = [pos[d * 3], pos[d * 3 + 1], pos[d * 3 + 2]]
            const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]]
            const w = [pd[0] - pa[0], pd[1] - pa[1], pd[2] - pa[2]]
            const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
            const out = n[0] * nrm[a * 3] + n[1] * nrm[a * 3 + 1] + n[2] * nrm[a * 3 + 2]
            if (out >= 0) tri.push(a, b, d)
            else tri.push(a, d, b)
          }
          if (ins.length === 1) emit(vertex(ins[0], out[0]), vertex(ins[0], out[1]), vertex(ins[0], out[2]))
          else if (ins.length === 3) emit(vertex(out[0], ins[0]), vertex(out[0], ins[1]), vertex(out[0], ins[2]))
          else {
            const a = vertex(ins[0], out[0])
            const b = vertex(ins[0], out[1])
            const d = vertex(ins[1], out[0])
            const e = vertex(ins[1], out[1])
            emit(a, b, d)
            emit(b, e, d)
          }
        }
      }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nrm), indices: Uint32Array.from(tri) }
}
