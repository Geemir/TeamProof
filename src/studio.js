export const views = ['front', 'back', 'left', 'right']
export const fonts = ['Varsity slab', 'Condensed', 'Institutional serif', 'Grotesk', 'Mono']
export const marks = ['doors', 'shield', 'plate', 'keys', 'tag', 'rule', 'disc']
const within = (n, min, max) => Number.isFinite(n) && n >= min && n <= max
const short = (s, max) => typeof s === 'string' && s.length <= max

export function template() {
  function text(id, value, x, y, size) {
    return {
      id,
      name: value,
      kind: 'text',
      text: value,
      x,
      y,
      size,
      angle: 0,
      font: 'Grotesk',
      track: 0,
      bold: true,
      italic: false,
      color: 'team',
    }
  }
  return {
    version: 1,
    colorway: 'gray',
    views: {
      front: Array.from('TIDE', (ch, i) => text('ch-' + i, ch, 340, 350 - 35 * i, 26)),
      back: [text('name', 'LIN', 300, 194, 26), text('number', '07', 300, 265, 68)],
      left: [
        {
          id: 'stripe',
          name: '袖标',
          kind: 'mark',
          mark: 'rule',
          x: 290,
          y: 210,
          size: 48,
          angle: -8,
          color: 'accent',
        },
      ],
      right: [text('club', 'TIDE', 300, 212, 20)],
    },
  }
}

// 校验兼容边界，保留 v1 文件里的自定义字段、图层顺序和 ID。
export function readProject(p) {
  if (p?.version !== 1 || !['gray', 'indigo'].includes(p.colorway))
    throw Error('请选择 Uniform Studio v1 项目 JSON')
  const ids = new Set()
  for (const view of views) {
    const layers = p.views?.[view]
    if (!Array.isArray(layers) || layers.length > 250) throw Error('缺少视图或图层数量超限：' + view)
    for (const e of layers) {
      if (!e || typeof e.id !== 'string' || !/^[-a-zA-Z0-9_]{1,80}$/.test(e.id) || ids.has(e.id))
        throw Error('图层 ID 重复或无效')
      ids.add(e.id)
      if (
        !short(e.name, 160) ||
        typeof e.color !== 'string' ||
        !/^(team|accent|paper|#[a-f\d]{6})$/i.test(e.color) ||
        !within(e.x, 0, 600) ||
        !within(e.y, 0, 550) ||
        !within(e.size, 1, 600) ||
        !within(e.angle, -360, 360)
      )
        throw Error('无效图层：' + e.id)
      if (e.kind === 'text' && fonts.includes(e.font) && short(e.text, 160) && within(e.track, -20, 20))
        continue
      if (e.kind === 'mark' && marks.includes(e.mark)) continue
      if (
        e.kind === 'image' &&
        typeof e.src === 'string' &&
        /^data:image\/(png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(e.src) &&
        Number.isFinite(e.ratio) &&
        e.ratio > 0
      )
        continue
      throw Error('无法读取图层：' + e.id)
    }
  }
  return p
}

export const manualLayouts = [
  { name: '直排', dx: 0, dy: 0, bend: 0 },
  { name: '弧排', dx: -12, dy: 0, bend: 18 },
]

export function openStudioDraft({ published, revision }, saved) {
  if (saved && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(saved.orderId)) {
    return {
      orderId: saved.orderId,
      project: readProject(saved.project),
      bindings: saved.bindings,
      baseRevision: Number.isSafeInteger(saved.baseRevision) && saved.baseRevision > 0 ? saved.baseRevision : null
    }
  }
  return { orderId: crypto.randomUUID(), project: published?.design ?? template(),
    bindings: published?.bindings, baseRevision: revision ?? null }
}

// Only the drawing and its print bindings belong in a shared proof.
export function publication(design, bindings) {
  readProject(design)
  const back = design.views.back.filter(layer => layer.kind === 'text')
  const { nickname, number } = bindings ?? {}
  if (nickname === number || ![nickname, number].every(id => back.some(layer => layer.id === id))) {
    throw Error('请将背印昵称和号码分别绑定到两个不同的背面文字图层')
  }
  const common = ['id', 'name', 'kind', 'color', 'x', 'y', 'size', 'angle']
  const fields = { text: ['text', 'font', 'track'], mark: ['mark'], image: ['src', 'ratio'] }
  const drawing = { version: design.version, colorway: design.colorway, views: {} }
  for (const side of views) {
    drawing.views[side] = design.views[side].map(layer => {
      const clean = Object.fromEntries([...common, ...fields[layer.kind]].map(key => [key, layer[key]]))
      if (layer.kind === 'text') Object.assign(clean, { bold: !!layer.bold, italic: !!layer.italic })
      return clean
    })
  }
  return { design: drawing, bindings: { nickname, number } }
}

export function personalized(project, row, bindings) {
  if (!row) return project
  const back = project.views.back.map(layer => {
    if (layer.id === bindings.nickname) return { ...layer, name: '背印昵称', text: row.printedNickname }
    if (layer.id === bindings.number) return { ...layer, name: '背印号码', text: row.printedNumber }
    return layer
  })
  return { ...project, views: { ...project.views, back } }
}

export function validLayout(l) {
  return (
    l &&
    Object.keys(l).every((k) => ['name', 'dx', 'dy', 'bend'].includes(k)) &&
    short(l.name, 40) &&
    l.name.trim().length > 0 &&
    [l.dx, l.dy, l.bend].every((v) => within(v, -40, 40))
  )
}

export function validBrief(b) {
  return (
    b &&
    ['up', 'down', 'right', 'left'].includes(b.direction) &&
    within(b.gap, 1, 100) &&
    (b.zone === null ||
      (b.zone &&
        within(b.zone.x, 0, 600) &&
        within(b.zone.y, 0, 550) &&
        within(b.zone.width, 1, 600 - b.zone.x) &&
        within(b.zone.height, 1, 550 - b.zone.y)))
  )
}

export function buildLayout(original, view, selected, brief, layout) {
  if (!views.includes(view) || !validBrief(brief) || !validLayout(layout)) throw Error('排版参数无效')
  const project = structuredClone(original)
  const layers = project.views[view].filter((e) => selected.includes(e.id) && e.kind === 'text')
  if (!layers.length || layers.length !== selected.length) throw Error('请选择有效文字图层')
  const n = layers.length
  const cx = layers.reduce((sum, e) => sum + e.x, 0) / n + layout.dx
  const cy = layers.reduce((sum, e) => sum + e.y, 0) / n + layout.dy
  const vertical = ['up', 'down'].includes(brief.direction)
  const sign = ['up', 'left'].includes(brief.direction) ? -1 : 1
  layers.forEach((e, i) => {
    const step = sign * (i - (n - 1) / 2) * brief.gap
    const bend = n === 1 ? 0 : layout.bend * Math.sin((Math.PI * i) / (n - 1))
    e.x = cx + (vertical ? bend : step)
    e.y = cy + (vertical ? step : bend)
  })
  return project
}

// 输入为浏览器按实际字体测得并旋转后的轴对齐包围盒。
export function checkBoxes(boxes, zone) {
  const issues = []
  for (const box of boxes) {
    const right = box.x + box.width,
      bottom = box.y + box.height
    if (box.x < 0 || box.y < 0 || right > 600 || bottom > 550)
      issues.push({ id: box.id, reason: '超出画布' })
    if (
      zone &&
      box.x < zone.x + zone.width &&
      right > zone.x &&
      box.y < zone.y + zone.height &&
      bottom > zone.y
    ) {
      issues.push({ id: box.id, reason: '进入禁放区' })
    }
  }
  return issues
}
