import { artwork } from './studio-render.js'
import { inspectArc, inspectInk, rosterFindings } from '../src/preflight.js'
import { views, personalized } from '../src/studio.js'
export { personalized }

export const defaultAreas = {
  front: { x: 165, y: 100, width: 270, height: 360 },
  back: { x: 165, y: 100, width: 270, height: 360 },
  left: { x: 235, y: 115, width: 110, height: 310 },
  right: { x: 250, y: 115, width: 110, height: 310 },
}
export async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function inspectPublished({ design, bindings, rows }) {
  for (const layer of Object.values(design.views).flat()) {
    if (layer.kind !== 'image') continue
    const image = new Image()
    image.src = layer.src
    try { await image.decode() } catch { throw Error('图层图片解码失败：' + layer.id) }
  }
  const { issues } = await inspectProject(design, { bindings, areas: defaultAreas, arcs: {} }, rows)
  return { issues, areas: defaultAreas }
}

// 以画布单位 1:1 栅格化实际 SVG。四周的保护像素可发现越过整张画布的墨迹。
async function rasterize(layer, project, ctx) {
  const w = ctx.canvas.width,
    h = ctx.canvas.height
  const xml =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="-2 -2 ' +
    w +
    ' ' +
    h +
    '">' +
    artwork(layer, project) +
    '</svg>'
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
  await image.decode()
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(image, 0, 0)
  const data = ctx.getImageData(0, 0, w, h).data
  let left = w,
    right = -1,
    top = h,
    bottom = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 16) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  if (right < left) return { id: layer.id, x: 0, y: 0, w: 0, h: 0, alpha: [] }
  const width = right - left + 1,
    height = bottom - top + 1,
    alpha = new Uint8Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      alpha[y * width + x] = data[((y + top) * w + x + left) * 4 + 3] >= 16 ? 1 : 0
    }
  return { id: layer.id, x: left - 2, y: top - 2, w: width, h: height, alpha }
}

export async function inspectProject(project, config, rows, alive = () => true) {
  const canvas = document.createElement('canvas')
  canvas.width = 604
  canvas.height = 554
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  await document.fonts.ready
  const issues = rosterFindings(rows).map((i) => ({ ...i, view: 'back', id: config.bindings[i.field] }))
  const backText = new Set(project.views.back.filter((e) => e.kind === 'text').map((e) => e.id))
  for (const [field, label] of [
    ['nickname', '昵称'],
    ['number', '号码'],
  ]) {
    const id = config.bindings[field]
    if (!backText.has(id) || config.bindings.nickname === config.bindings.number) {
      issues.push({
        rule: 'binding',
        view: 'back',
        id: id || label,
        expected: label + '对应一个独立的背面文字图层',
        actual: backText.has(id) ? '重复绑定' : '缺少绑定',
      })
    }
  }
  const baseKey = await digest([
    project.colorway,
    project.views,
    config.areas,
    config.arcs,
    config.bindings,
  ])
  const receipts = new Map()
  for (const row of rows) receipts.set(row.id, await digest([baseKey, row]))
  for (const view of views) {
    const base = project.views[view]
    const cache = new WeakMap()
    const arc = config.arcs[view]
    if (arc) issues.push(...inspectArc(base, arc).map((i) => ({ ...i, view })))
    for (const row of view === 'back' ? rows : [null]) {
      if (!alive()) throw Error('预检输入已更新')
      const layers = row ? personalized(project, row, config.bindings).views.back : base
      const masks = []
      for (const layer of layers) {
        if (!alive()) throw Error('预检输入已更新')
        if (!cache.has(layer)) cache.set(layer, await rasterize(layer, project, ctx))
        masks.push(cache.get(layer))
      }
      for (const issue of inspectInk(masks, config.areas[view])) {
        const item = { ...issue, view, member: row?.id }
        if (item.rule === 'overlap') {
          const pair = layers.filter((l) => l.id === item.id || l.id === item.above)
          item.waiver = await digest([view, row?.id, pair])
        }
        issues.push(item)
      }
    }
  }
  return { issues, receipts }
}
