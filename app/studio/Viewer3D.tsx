'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import { drawGraphic } from '@/lib/graphics'
import { colourHex, renderMockup, shade } from '@/lib/mockup'
import { printTile } from '@/lib/print/motifs'
import type { GarmentSpec, Panel } from '@/lib/spec/schema'
import { canDrape } from '@/lib/drape/support'
import { buildGarmentModel, type Decal, type GarmentModel } from '@/lib/three/model'
import { Svg } from './ui'

export type ViewCommand = { kind: 'front' | 'side' | 'back' | 'reset' | 'zoomIn' | 'zoomOut' | 'fit'; n: number }

interface Props {
  spec: GarmentSpec
  turntable: boolean
  command: ViewCommand
  onUserTurn?: () => void
  /** Zoom as a percentage of the framed view, reported as it changes. */
  onZoom?: (pct: number) => void
  /** Sew the real pattern pieces on an avatar and let them settle (garments that support it). */
  drape?: boolean
  /** Show the avatar under a draped garment */
  avatar?: boolean
  onDrape?: (state: DrapeState) => void
  /** Filled with a function that returns the current view as a small JPEG data URL, for the assistant to look at. */
  /** Copies the view out as a JPEG. With product true it shoots the garment straight on, cropped 4:5, for a gallery card. */
  snapshotRef?: { current: ((opts?: { product?: boolean }) => string | null) | null }
}

export type DrapeState = 'off' | 'running' | 'done' | 'error'

/** Which colour-blocking zone a 3D part belongs to, by its name. */
function panelOf(name: string, garment: GarmentSpec['garment']): Panel | null {
  if (/^front/.test(name)) return 'front'
  if (/^back/.test(name)) return 'back'
  if (/^sleeve/.test(name)) return 'sleeves'
  if (/^hood/.test(name)) return garment === 'hoodie' ? 'hood' : null
  if (name === 'yoke') return 'yoke'
  if (name === 'collar' || name === 'stand') return 'collar'
  return null
}

/** Fields that change the cut or the cloth. Colour and prints don't need a new drape. */
function shapeKey(sp: GarmentSpec) {
  return JSON.stringify([sp.garment, sp.sizeProfile, sp.sizes, sp.fit, sp.length, sp.sleeve, sp.details, sp.shellFabricId, sp.adjust, sp.sizeChartOverrides])
}

const AZIMUTH: Record<string, number> = { front: 0, side: Math.PI / 2, back: Math.PI, reset: 0.45 }

function webglOk(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image()
    i.decoding = 'async'
    i.onload = () => res(i)
    i.onerror = () => rej(new Error('image'))
    i.src = src
  })
}

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

/** One print repeat drawn into a canvas, ready to tile as a texture. */
async function tileCanvas(spec: GarmentSpec): Promise<{ canvas: HTMLCanvasElement; w: number; h: number }> {
  const t = printTile(spec.artwork)
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = Math.max(64, Math.min(2048, Math.round((512 * t.h) / t.w)))
  const ctx = canvas.getContext('2d')!
  const art = spec.artwork
  if (art.source === 'upload' && art.imageDataUrl) {
    // Draw the upload directly: an <image> inside an SVG is slower and less reliable.
    const img = await loadImage(art.imageDataUrl)
    const k = Math.max(canvas.width / img.width, canvas.height / img.height)
    ctx.drawImage(img, (canvas.width - img.width * k) / 2, (canvas.height - img.height * k) / 2, img.width * k, img.height * k)
  } else {
    ctx.drawImage(await loadImage(svgUrl(t.svg)), 0, 0, canvas.width, canvas.height)
  }
  return { canvas, w: t.w, h: t.h }
}

const PX_PER_MM = 4

/** Placement artwork or stitch lines for one decal, drawn at 4 px per mm. */
async function decalCanvas(d: Decal, spec: GarmentSpec, stitch: string): Promise<HTMLCanvasElement | null> {
  const scale = Math.min(PX_PER_MM, 1024 / Math.max(d.w, d.h))
  const c = document.createElement('canvas')
  c.width = Math.max(8, Math.round(d.w * scale))
  c.height = Math.max(8, Math.round(d.h * scale))
  const ctx = c.getContext('2d')!
  ctx.scale(scale, scale)
  if (d.kind === 'stitch') {
    ctx.strokeStyle = stitch
    ctx.fillStyle = stitch
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const s of d.strokes ?? []) {
      ctx.beginPath()
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      if (s.closed) ctx.closePath()
      if (s.fill) {
        ctx.fill()
        continue
      }
      ctx.lineWidth = s.width ?? 1.1
      ctx.setLineDash(s.dashed ? [3.2, 2.2] : [])
      ctx.stroke()
    }
    return c
  }
  if (d.kind === 'graphic') {
    if (!d.graphic) return null
    await document.fonts?.ready
    await drawGraphic(ctx, d.graphic, d.w, d.h)
    return c
  }
  const art = spec.artwork
  if (art.source === 'upload' && art.imageDataUrl) {
    const img = await loadImage(art.imageDataUrl)
    const k = Math.min(d.w / img.width, d.h / img.height)
    ctx.drawImage(img, (d.w - img.width * k) / 2, (d.h - img.height * k) / 2, img.width * k, img.height * k)
    return c
  }
  if (art.source === 'motif') {
    const { canvas, w, h } = await tileCanvas(spec)
    const pattern = ctx.createPattern(canvas, 'repeat')
    if (!pattern) return null
    pattern.setTransform(new DOMMatrix().rotateSelf(art.angleDeg).scaleSelf(w / canvas.width, h / canvas.height))
    ctx.fillStyle = pattern
    const r = Math.min(d.w, d.h) * 0.08
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(0, 0, d.w, d.h, r)
    else ctx.rect(0, 0, d.w, d.h)
    ctx.fill()
    return c
  }
  ctx.strokeStyle = 'rgba(160,160,160,0.9)'
  ctx.setLineDash([6, 4])
  ctx.lineWidth = 1.2
  ctx.strokeRect(1, 1, d.w - 2, d.h - 2)
  return c
}

function isDark(hex: string): boolean {
  const v = Number.parseInt(hex.slice(1), 16)
  return 0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255) < 110
}

/** The surface of a cloth, drawn as a bump pattern: knit loops, rib, or a weave. */
type Weave = 'jersey' | 'heavy' | 'rib' | 'plain' | 'oxford' | 'linen' | 'twill' | 'denim' | 'cord'

function weaveFor(fabricId: string, garment: GarmentSpec['garment'], trim: boolean): Weave {
  const knit = garment === 'tshirt' || garment === 'hoodie'
  if (trim && knit) return 'rib'
  if (/cord/.test(fabricId)) return 'cord'
  if (/denim/.test(fabricId)) return 'denim'
  if (/twill|suiting|ripstop/.test(fabricId)) return 'twill'
  if (/linen|chambray|slub/.test(fabricId)) return 'linen'
  if (/oxford|flannel|seersucker/.test(fabricId)) return 'oxford'
  if (/fleece|terry|scuba|loopknit|waffle|-240|pique/.test(fabricId)) return 'heavy'
  if (knit) return 'jersey'
  return 'plain'
}

/** Size of one repeat in millimetres, and how strongly it catches the light. */
const WEAVE: Record<Weave, { w: number; h: number; k: number }> = {
  jersey: { w: 2, h: 1.7, k: 0.35 },
  heavy: { w: 2.6, h: 2.1, k: 0.45 },
  rib: { w: 3.2, h: 2, k: 0.7 },
  plain: { w: 0.9, h: 0.9, k: 0.18 },
  oxford: { w: 1.6, h: 1.6, k: 0.3 },
  linen: { w: 1.4, h: 1.4, k: 0.35 },
  twill: { w: 2, h: 2, k: 0.4 },
  denim: { w: 2.4, h: 2.4, k: 0.6 },
  cord: { w: 3.2, h: 3.2, k: 0.9 },
}

function weaveNormal(kind: Weave): THREE.Texture {
  const N = 128
  const hash = (x: number, y: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
    return v - Math.floor(v)
  }
  const seg = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax
    const dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(x - ax - t * dx, y - ay - t * dy)
  }
  const height = (x: number, y: number): number => {
    const TAU = Math.PI * 2
    switch (kind) {
      case 'jersey':
      case 'heavy': {
        // One loop: two legs of a V meeting at the bottom of the course.
        const d = Math.min(seg(x, y, 0.06, 0, 0.46, 1), seg(x, y, 0.94, 0, 0.54, 1), seg(x, y, 0.06, 1, 0.46, 2), seg(x, y, 0.94, 1, 0.54, 2), seg(x, y + 1, 0.06, 0, 0.46, 1), seg(x, y + 1, 0.94, 0, 0.54, 1))
        return Math.exp(-((d / 0.17) ** 2)) + (kind === 'heavy' ? 0.15 * hash(Math.floor(x * 16), Math.floor(y * 16)) : 0)
      }
      case 'rib':
        return (0.5 + 0.5 * Math.cos(TAU * x)) ** 0.7 * (0.92 + 0.08 * Math.cos(TAU * y))
      case 'plain':
      case 'oxford':
      case 'linen': {
        const warp = 0.5 + 0.5 * Math.cos(TAU * x)
        const weft = 0.5 + 0.5 * Math.cos(TAU * y)
        const over = Math.sin(TAU * x) * Math.sin(TAU * y) > 0 ? warp : weft
        const slub = kind === 'linen' ? 0.25 * hash(Math.floor(x * 2), 0) : 0
        return over * (1 + slub)
      }
      case 'twill':
      case 'denim':
        return (0.5 + 0.5 * Math.cos(TAU * (x * 2 - y))) ** (kind === 'denim' ? 0.6 : 1)
      case 'cord':
        return Math.abs(Math.sin(Math.PI * x)) ** 0.6
    }
  }
  const hs = new Float32Array(N * N)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) hs[j * N + i] = height(i / N, j / N)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = N
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(N, N)
  const at = (i: number, j: number) => hs[((j + N) % N) * N + ((i + N) % N)]
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const dx = (at(i + 1, j) - at(i - 1, j)) * 6
      const dy = (at(i, j + 1) - at(i, j - 1)) * 6
      const l = Math.hypot(dx, dy, 1)
      const o = (j * N + i) * 4
      img.data[o] = ((-dx / l) * 0.5 + 0.5) * 255
      img.data[o + 1] = ((dy / l) * 0.5 + 0.5) * 255
      img.data[o + 2] = ((1 / l) * 0.5 + 0.5) * 255
      img.data[o + 3] = 255
    }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.NoColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  const { w, h } = WEAVE[kind]
  tex.repeat.set(1 / w, 1 / h)
  return tex
}

function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.geometry.dispose()
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose()
      mat.dispose()
    }
  })
}

interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  garment: THREE.Group
  avatar: THREE.Mesh | null
  ground: THREE.Mesh
  sun: THREE.DirectionalLight
  goal: number | null
  radius: number
  zoom: number | null
  /** 0 to 1: how far a newly swapped-in garment has eased into place. */
  settle: number
}

export default function Viewer3D(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)
  const [supported, setSupported] = useState(true)
  const onUserTurn = useRef(props.onUserTurn)
  onUserTurn.current = props.onUserTurn
  const onZoom = useRef(props.onZoom)
  onZoom.current = props.onZoom
  const snapshotRef = props.snapshotRef

  // Scene, camera, lights and the render loop. Built once.
  useEffect(() => {
    const el = host.current
    if (!el) return
    if (!webglOk()) {
      setSupported(false)
      return
    }
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      setSupported(false)
      return
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = env
    pmrem.dispose()

    const camera = new THREE.PerspectiveCamera(28, 1, 10, 30000)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.rotateSpeed = 0.7
    controls.minPolarAngle = Math.PI * 0.18
    controls.maxPolarAngle = Math.PI * 0.62
    controls.autoRotateSpeed = 1.6

    // Studio lighting for a product shot: a soft warm key that casts the shadow,
    // a cool fill from the other side and a rim light behind to lift the outline.
    const sun = new THREE.DirectionalLight(0xfff8f0, 1.45)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.radius = 10
    sun.shadow.bias = -0.0004
    scene.add(sun, sun.target)
    const fill = new THREE.DirectionalLight(0xeef2ff, 0.38)
    fill.position.set(-1.2, 0.4, 1)
    const rim = new THREE.DirectionalLight(0xffffff, 0.75)
    rim.position.set(0.4, 1.1, -1.6)
    scene.add(fill, rim)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9088, 0.42))

    const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShadowMaterial({ opacity: 0.2 }))
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    scene.add(ground)

    const garment = new THREE.Group()
    scene.add(garment)

    const s: Stage = { renderer, scene, camera, controls, garment, avatar: null, ground, sun, goal: null, radius: 2500, zoom: null, settle: 1 }
    stage.current = s

    controls.addEventListener('start', () => {
      s.goal = null
      s.zoom = null
      onUserTurn.current?.()
    })

    const resize = () => {
      const w = el.clientWidth || 1
      const h = el.clientHeight || 1
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    const offset = new THREE.Vector3()
    const sph = new THREE.Spherical()
    let lastPct = 0
    renderer.setAnimationLoop(() => {
      if (s.goal !== null) {
        // Ease toward a preset view along the shortest way round.
        offset.copy(camera.position).sub(controls.target)
        sph.setFromVector3(offset)
        let d = s.goal - sph.theta
        d = Math.atan2(Math.sin(d), Math.cos(d))
        const dp = Math.PI * 0.46 - sph.phi
        const dr = s.radius - sph.radius
        if (Math.abs(d) < 0.002 && Math.abs(dp) < 0.002 && Math.abs(dr) < 1) s.goal = null
        sph.theta += d * 0.14
        sph.phi += dp * 0.14
        sph.radius += dr * 0.14
        offset.setFromSpherical(sph)
        camera.position.copy(controls.target).add(offset)
      }
      if (s.zoom !== null) {
        offset.copy(camera.position).sub(controls.target)
        const r = offset.length()
        const next = r + (s.zoom - r) * 0.2
        if (Math.abs(s.zoom - r) < 1) s.zoom = null
        camera.position.copy(controls.target).add(offset.setLength(next))
      }
      if (s.settle < 1) {
        // A new garment eases into place instead of popping in.
        s.settle = Math.min(1, s.settle + 0.06)
        const k = 1 - Math.pow(1 - s.settle, 3)
        s.garment.position.y = (1 - k) * 14
        s.garment.scale.setScalar(0.985 + 0.015 * k)
      }
      controls.update()
      const pct = Math.round((s.radius / camera.position.distanceTo(controls.target)) * 100)
      if (pct !== lastPct) {
        lastPct = pct
        onZoom.current?.(pct)
      }
      renderer.render(scene, camera)
    })

    // A straight-on shot of the settled garment for the gallery, without moving the user's camera.
    const productShot = (): string | null => {
      const st = stage.current
      if (!st || !st.garment.children.length) return null
      const box = new THREE.Box3().setFromObject(st.garment)
      if (box.isEmpty()) return null
      const shot = camera.clone()
      const c = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const src = renderer.domElement
      const aspect = src.width / Math.max(1, src.height)
      shot.aspect = aspect
      // Fit the garment's height (or its width, if that is the tighter side) into a 4:5 crop with a margin.
      const cropH = Math.min(1, aspect >= 0.8 ? 1 : aspect / 0.8)
      const tan = Math.tan(THREE.MathUtils.degToRad(shot.fov / 2))
      const needH = (size.y * 1.16) / cropH
      const needW = (size.x * 1.16 * 1.25) / cropH
      const dist = Math.max(needH, needW / Math.max(aspect, 0.01)) / 2 / tan + size.z / 2
      shot.position.set(c.x, c.y + size.y * 0.02, c.z + dist)
      shot.lookAt(c)
      shot.updateProjectionMatrix()
      const keep = { y: st.garment.position.y, k: st.garment.scale.x, avatar: st.avatar?.visible ?? false }
      st.garment.position.y = 0
      st.garment.scale.setScalar(1)
      if (st.avatar) st.avatar.visible = false
      renderer.render(scene, shot)
      const h = src.height * cropH
      const w = h * 0.8
      const out = document.createElement('canvas')
      out.width = 480
      out.height = 600
      const ctx = out.getContext('2d')
      let url: string | null = null
      if (ctx) {
        ctx.fillStyle = '#f3f2ef'
        ctx.fillRect(0, 0, out.width, out.height)
        ctx.drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, out.width, out.height)
        try {
          url = out.toDataURL('image/jpeg', 0.84)
        } catch {
          url = null
        }
      }
      st.garment.position.y = keep.y
      st.garment.scale.setScalar(keep.k)
      if (st.avatar) st.avatar.visible = keep.avatar
      renderer.render(scene, camera)
      return url
    }

    if (snapshotRef)
      snapshotRef.current = (opts) => {
        if (opts?.product) return productShot()
        // Draw a fresh frame and copy it out in the same tick, while the drawing buffer still holds it.
        renderer.render(scene, camera)
        const src = renderer.domElement
        const k = Math.min(1, 640 / Math.max(src.width, src.height))
        const out = document.createElement('canvas')
        out.width = Math.max(1, Math.round(src.width * k))
        out.height = Math.max(1, Math.round(src.height * k))
        const ctx = out.getContext('2d')
        if (!ctx) return null
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, out.width, out.height)
        ctx.drawImage(src, 0, 0, out.width, out.height)
        try {
          return out.toDataURL('image/jpeg', 0.82)
        } catch {
          return null
        }
      }

    return () => {
      if (snapshotRef) snapshotRef.current = null
      renderer.setAnimationLoop(null)
      ro.disconnect()
      controls.dispose()
      disposeGroup(scene)
      env.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      stage.current = null
    }
  }, [])

  // Only rebuild for changes that show on the garment, not for the name, quantities or notes.
  const sp = props.spec
  const img = sp.artwork.imageDataUrl
  const looks = JSON.stringify([sp.garment, sp.sizeProfile, sp.fit, sp.length, sp.sleeve, sp.details, sp.shellFabricId, sp.print.method, { ...sp.artwork, imageDataUrl: img ? `${img.length}:${img.slice(-48)}` : '' }, sp.colors[0], sp.trimColor, sp.panelColors, sp.adjust, sp.sizeChartOverrides, sp.graphics.map((g) => ({ ...g, imageDataUrl: g.imageDataUrl ? `${g.imageDataUrl.length}:${g.imageDataUrl.slice(-32)}` : '' }))])
  const specRef = useRef(sp)
  specRef.current = sp
  // `looks` stands in for the spec here, on purpose.
  const visual = useMemo(() => specRef.current, [looks])
  const quick = useMemo<GarmentModel | null>(() => {
    try {
      return buildGarmentModel(visual)
    } catch {
      return null
    }
  }, [visual])

  // The drape runs in a worker: pieces laid round the avatar, then sewn and settled.
  const drapeOn = props.drape !== false && canDrape(sp)
  const shape = shapeKey(sp)
  const [draped, setDraped] = useState<{ key: string; model: GarmentModel } | null>(null)
  const [busy, setBusy] = useState(false)
  const easeNext = useRef(false)
  const [failed, setFailed] = useState(false)
  const pendingSkin = useRef<{ positions: Float32Array; normals: Float32Array; indices: Uint32Array } | null>(null)
  const worker = useRef<Worker | null>(null)
  const jobId = useRef(0)
  const onDrape = useRef(props.onDrape)
  onDrape.current = props.onDrape
  useEffect(() => {
    if (typeof Worker === 'undefined') return
    const w = new Worker(new URL('./drape.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onmessage = (e: MessageEvent) => {
      const m = e.data
      if (m.id !== jobId.current) return
      const s = stage.current
      if (m.kind === 'start') {
        // Keep the avatar's new shape until the drape is ready, then show both together.
        pendingSkin.current = m.skin
        setFailed(false)
      } else if (m.kind === 'done') {
        const skin = pendingSkin.current
        pendingSkin.current = null
        if (s && skin) {
          if (s.avatar) {
            s.scene.remove(s.avatar)
            s.avatar.geometry.dispose()
          }
          const g = new THREE.BufferGeometry()
          g.setAttribute('position', new THREE.BufferAttribute(skin.positions, 3))
          g.setAttribute('normal', new THREE.BufferAttribute(skin.normals, 3))
          g.setIndex(new THREE.BufferAttribute(skin.indices, 1))
          const avatar = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd8d2cb, roughness: 0.75, metalness: 0 }))
          avatar.castShadow = true
          avatar.receiveShadow = true
          avatar.name = 'avatar'
          s.avatar = avatar
          s.scene.add(avatar)
        }
        easeNext.current = true
        setBusy(false)
        setDraped({ key: m.key, model: m.model })
        onDrape.current?.('done')
      } else if (m.kind === 'error') {
        setBusy(false)
        setDraped(null)
        setFailed(true)
        onDrape.current?.('error')
      }
    }
    return () => {
      w.terminate()
      worker.current = null
    }
  }, [])
  useEffect(() => {
    const w = worker.current
    if (!w || !drapeOn) {
      setBusy(false)
      onDrape.current?.('off')
      return
    }
    jobId.current += 1
    w.postMessage({ id: jobId.current, key: shape, spec: specRef.current })
    setBusy(true)
    onDrape.current?.('running')
  }, [shape, drapeOn])
  useEffect(() => {
    const s = stage.current
    if (s?.avatar) s.avatar.visible = drapeOn && !failed && props.avatar !== false
  }, [drapeOn, failed, props.avatar, draped])
  // Until the first drape arrives, show nothing rather than a different garment. The
  // rough model built straight from measurements is only a fallback when the drape fails.
  const model = drapeOn && !failed ? (draped?.model ?? null) : quick

  // Rebuild the garment when the design changes.
  const framed = useRef('')
  useEffect(() => {
    const s = stage.current
    if (!s || !model) return
    let cancelled = false
    const spec = visual
    const base = colourHex(spec.colors[0])
    const allOver = spec.print.method === 'sublimation-all-over' && spec.artwork.source !== 'none'
    const contrast = spec.trimColor ? colourHex(spec.trimColor, base) : ''
    const trimHex = contrast || (allOver ? colourHex(spec.artwork.palette[0], base) : shade(base, isDark(base) ? 0.06 : -0.08))
    const stitch = isDark(base) ? shade(base, 0.32) : shade(base, -0.38)
    const fleece = /fleece|terry/.test(spec.shellFabricId)
    const twill = /twill|denim/.test(spec.shellFabricId)

    const aniso = s.renderer.capabilities.getMaxAnisotropy()
    const cloth = (hex: string, trimPart: boolean, outward: boolean) => {
      const kind = weaveFor(spec.shellFabricId, spec.garment, trimPart)
      const normalMap = weaveNormal(kind)
      normalMap.anisotropy = aniso
      const k = WEAVE[kind].k
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(hex),
        roughness: twill ? 0.8 : 0.92,
        sheen: fleece ? 0.9 : 0.6,
        sheenRoughness: fleece ? 0.85 : 0.55,
        sheenColor: new THREE.Color(0xffffff).multiplyScalar(fleece ? 0.35 : 0.22),
        normalMap,
        normalScale: new THREE.Vector2(k, k),
        vertexColors: true,
        side: THREE.DoubleSide,
      })
      // The inside of a garment sits in its own shadow.
      if (outward) {
        mat.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\tif (!gl_FrontFacing) diffuseColor.rgb *= 0.58;')
        }
        mat.customProgramCacheKey = () => 'garment-inside'
      }
      return mat
    }
    const shellHex = allOver ? colourHex(spec.artwork.palette[0], base) : base
    const shells = [cloth(shellHex, false, true), cloth(shellHex, false, false)]
    const trims = [cloth(trimHex, true, true), cloth(trimHex, true, false)]
    const hardware = new THREE.MeshStandardMaterial({ color: 0xd9d9d9, metalness: 0.6, roughness: 0.35 })
    // Colour blocking: a zone with its own colour gets plain cloth in that colour.
    const blocks = new Map<string, THREE.MeshPhysicalMaterial[]>()
    const blockFor = (name: string, pick: number) => {
      const zone = panelOf(name, spec.garment)
      const hex = zone ? spec.panelColors?.[zone] : ''
      if (!hex) return null
      if (!blocks.has(hex)) blocks.set(hex, [cloth(hex, false, true), cloth(hex, false, false)])
      return blocks.get(hex)?.[pick] ?? null
    }

    const next = new THREE.Group()
    const byName = new Map<string, THREE.Mesh>()
    for (const p of model.parts) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(p.positions, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uvs, 2))
      g.setIndex(p.indices)
      g.setAttribute('color', new THREE.Float32BufferAttribute(p.shade.flatMap((v) => [v, v, v]), 3))
      g.computeVertexNormals()
      const pick = p.outward ? 0 : 1
      const block = p.material === 'shell' ? blockFor(p.name, pick) : null
      const asTrim = p.material === 'trim' || (contrast && p.accent && !block)
      const mesh = new THREE.Mesh(g, p.material === 'hardware' ? hardware : asTrim ? trims[pick] : (block ?? shells[pick]))
      mesh.name = p.name
      mesh.castShadow = true
      mesh.receiveShadow = true
      next.add(mesh)
      byName.set(p.name, mesh)
    }
    next.updateMatrixWorld(true)
    // Drop the materials no part uses, so a rebuild leaks nothing.
    const used = new Set<THREE.Material>()
    next.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) used.add(m.material as THREE.Material)
    })
    for (const m of [...shells, ...trims, ...[...blocks.values()].flat()])
      if (!used.has(m)) {
        m.normalMap?.dispose()
        m.dispose()
      }

    const old = s.garment
    s.scene.remove(old)
    disposeGroup(old)
    s.scene.add(next)
    s.garment = next
    // A fresh drape drops gently into place; colour and print edits swap in place.
    if (easeNext.current) {
      easeNext.current = false
      s.settle = 0
    }

    // Frame the garment once per garment type, so edits don't move the camera.
    const [x0, y0, z0] = model.min
    const [x1, y1, z1] = model.max
    const centre = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    const height = y1 - y0
    const span = Math.max(height, (x1 - x0) * 0.9)
    s.radius = (span / 2 / Math.tan(THREE.MathUtils.degToRad(s.camera.fov / 2))) * 1.32
    s.controls.minDistance = s.radius * 0.45
    s.controls.maxDistance = s.radius * 2.2
    let floor = y0
    if (s.avatar?.visible) {
      if (!s.avatar.geometry.boundingBox) s.avatar.geometry.computeBoundingBox()
      floor = Math.min(y0, s.avatar.geometry.boundingBox?.min.y ?? y0)
    }
    s.ground.position.set(centre.x, floor - 4, centre.z)
    s.ground.scale.setScalar(Math.max(x1 - x0, z1 - z0) * 1.6)
    s.sun.position.set(centre.x + span * 0.6, y1 + span * 1.1, centre.z + span * 0.9)
    s.sun.target.position.copy(centre)
    const cam = s.sun.shadow.camera
    cam.left = cam.bottom = -span
    cam.right = cam.top = span
    cam.near = 10
    cam.far = span * 4
    cam.updateProjectionMatrix()
    if (framed.current !== spec.garment) {
      framed.current = spec.garment
      s.controls.target.copy(centre)
      const sph = new THREE.Spherical(s.radius, Math.PI * 0.46, AZIMUTH.reset)
      s.camera.position.copy(centre).add(new THREE.Vector3().setFromSpherical(sph))
      s.goal = null
    } else {
      s.controls.target.lerp(centre, 1)
    }

    // Repeat print as a texture in fabric millimetres, at its true scale.
    if (allOver) {
      tileCanvas(spec)
        .then(({ canvas, w, h }) => {
          if (cancelled) return
          const tex = new THREE.CanvasTexture(canvas)
          tex.colorSpace = THREE.SRGBColorSpace
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping
          tex.repeat.set(1 / w, 1 / h)
          tex.rotation = THREE.MathUtils.degToRad(-spec.artwork.angleDeg)
          tex.anisotropy = s.renderer.capabilities.getMaxAnisotropy()
          for (const shell of shells) {
            shell.map = tex
            shell.color.set(0xffffff)
            shell.needsUpdate = true
          }
        })
        .catch(() => {})
    }

    // Placement prints and stitch lines, projected onto the surface.
    const ray = new THREE.Raycaster()
    for (const d of model.decals) {
      const targets = d.targets.map((t) => byName.get(t)).filter((m): m is THREE.Mesh => !!m)
      if (!targets.length) continue
      const front = d.side === 'front'
      ray.set(new THREE.Vector3(d.x, d.y, front ? 5000 : -5000), new THREE.Vector3(0, 0, front ? -1 : 1))
      const hit = ray.intersectObjects(targets, false)[0]
      if (!hit) continue
      decalCanvas(d, spec, stitch)
        .then((canvas) => {
          if (cancelled || !canvas) return
          const tex = new THREE.CanvasTexture(canvas)
          tex.colorSpace = THREE.SRGBColorSpace
          tex.anisotropy = s.renderer.capabilities.getMaxAnisotropy()
          const mat = new THREE.MeshStandardMaterial({
            map: tex,
            transparent: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            roughness: d.kind === 'art' ? 0.7 : 0.9,
            side: THREE.FrontSide,
          })
          const pos = hit.point.clone()
          const rot = new THREE.Euler(0, front ? 0 : Math.PI, THREE.MathUtils.degToRad(-(d.rotation ?? 0)))
          const size = new THREE.Vector3(d.w, d.h, 150)
          for (const m of targets) {
            const g = new DecalGeometry(m, pos, rot, size)
            if (!g.getAttribute('position')?.count) {
              g.dispose()
              continue
            }
            const dm = new THREE.Mesh(g, mat)
            dm.renderOrder = 2
            next.add(dm)
          }
        })
        .catch(() => {})
    }

    return () => {
      cancelled = true
    }
  }, [model, visual])

  useEffect(() => {
    const s = stage.current
    if (s) s.controls.autoRotate = props.turntable
  }, [props.turntable])

  useEffect(() => {
    const s = stage.current
    if (!s || !props.command.n) return
    const k = props.command.kind
    const r = s.camera.position.distanceTo(s.controls.target)
    const clampR = (v: number) => Math.min(s.controls.maxDistance, Math.max(s.controls.minDistance, v))
    if (k === 'zoomIn') s.zoom = clampR((s.zoom ?? r) / 1.25)
    else if (k === 'zoomOut') s.zoom = clampR((s.zoom ?? r) * 1.25)
    else if (k === 'fit') s.zoom = s.radius
    else {
      s.zoom = null
      s.goal = AZIMUTH[k]
    }
  }, [props.command])

  const fallback = useMemo(() => (supported ? '' : renderMockup(props.spec, { side: 'front', idPrefix: 'fallback' })), [supported, props.spec])

  return (
    <div ref={host} className="viewer">
      {supported ? null : <Svg className="viewer-fallback" markup={fallback} label={`${props.spec.styleName}, front view`} />}
      {supported && drapeOn && !failed && !draped ? (
        <div className="viewer-veil" role="status">
          <span className="spinner" aria-hidden="true" />
          Cutting and sewing the pieces
        </div>
      ) : null}
      {supported && drapeOn && !failed && draped && busy ? (
        <div className="drape-status" role="status">
          <span className="drape-dot" aria-hidden="true" />
          Updating the drape
        </div>
      ) : null}
    </div>
  )
}
