'use client'

/**
 * Generated placement art comes on a plain white or near-white ground. A print has no ground,
 * so clear the background that touches the edges (white inside the design stays), soften the
 * cut edge, and cap the size. Returns the input unchanged if the corners are not a plain light colour.
 */
export async function knockOutBackground(dataUrl: string, max = 1024): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image()
    i.onload = () => res(i)
    i.onerror = () => rej(new Error('Could not read the artwork'))
    i.src = dataUrl
  })
  const k = Math.min(1, max / Math.max(img.width, img.height))
  const W = Math.max(1, Math.round(img.width * k))
  const H = Math.max(1, Math.round(img.height * k))
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, W, H)
  const data = ctx.getImageData(0, 0, W, H)
  const px = data.data

  // Background colour: the average of the four corner patches, if they agree and are light.
  const patch = Math.max(2, Math.round(Math.min(W, H) * 0.02))
  const corners = [
    [0, 0],
    [W - patch, 0],
    [0, H - patch],
    [W - patch, H - patch],
  ]
  const means = corners.map(([cx, cy]) => {
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let y = cy; y < cy + patch; y++)
      for (let x = cx; x < cx + patch; x++) {
        const o = (y * W + x) * 4
        r += px[o]
        g += px[o + 1]
        b += px[o + 2]
        n++
      }
    return [r / n, g / n, b / n]
  })
  const bg = [0, 1, 2].map((ch) => means.reduce((s, m) => s + m[ch], 0) / 4)
  const spread = Math.max(...means.map((m) => Math.hypot(m[0] - bg[0], m[1] - bg[1], m[2] - bg[2])))
  const light = Math.min(...bg) > 200
  if (spread > 24 || !light) return k < 1 ? c.toDataURL('image/png') : dataUrl

  // Flood fill from the border through pixels close to the background colour.
  const near = 38
  const soft = 70
  const dist = (i: number) => Math.hypot(px[i * 4] - bg[0], px[i * 4 + 1] - bg[1], px[i * 4 + 2] - bg[2])
  const seen = new Uint8Array(W * H)
  const stack: number[] = []
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x)
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1)
  while (stack.length) {
    const i = stack.pop()!
    if (seen[i]) continue
    const d = dist(i)
    if (d > soft) continue
    seen[i] = 1
    // Close to the ground: clear. A little further: the anti-aliased edge, partly clear.
    px[i * 4 + 3] = d <= near ? 0 : Math.round((255 * (d - near)) / (soft - near))
    if (d > near) continue
    const x = i % W
    if (x > 0) stack.push(i - 1)
    if (x < W - 1) stack.push(i + 1)
    if (i >= W) stack.push(i - W)
    if (i < W * (H - 1)) stack.push(i + W)
  }
  ctx.putImageData(data, 0, 0)
  return c.toDataURL('image/png')
}
