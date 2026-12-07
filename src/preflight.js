import { rosterErrors } from './proof.js'

const degrees = (radians) => (radians * 180) / Math.PI
const wrap = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180

// 折线的有向弧长决定读序。顶点取相邻线段夹角的平分线，段内插值。
export function inspectArc(layers, arc) {
  const { points, ids, expected, offset } = arc
  const angles = points.slice(1).map((p, i) => degrees(Math.atan2(p.y - points[i].y, p.x - points[i].x)))
  const tangents = points.map((_, i) =>
    i === 0
      ? angles[0]
      : i === angles.length
        ? angles.at(-1)
        : angles[i - 1] + wrap(angles[i] - angles[i - 1]) / 2,
  )
  function project(layer) {
    let nearest = Infinity,
      distance = 0,
      position = 0,
      tangent = 0
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        dx = b.x - a.x,
        dy = b.y - a.y
      const length = Math.hypot(dx, dy)
      if (!length) continue
      const t = Math.max(
        0,
        Math.min(1, ((layer.x - a.x) * dx + (layer.y - a.y) * dy) / (length * length)),
      )
      const error = Math.hypot(layer.x - a.x - t * dx, layer.y - a.y - t * dy)
      if (error < nearest) {
        nearest = error
        position = distance + t * length
        tangent = tangents[i - 1] + wrap(tangents[i] - tangents[i - 1]) * t
      }
      distance += length
    }
    return { layer, position, tangent }
  }
  const findings = []
  const byId = new Map(layers.map((e) => [e.id, e]))
  const ordered = []
  for (const id of ids) {
    const layer = byId.get(id)
    if (layer?.kind === 'text') ordered.push(project(layer))
    else findings.push({ rule: 'missing-layer', id, expected: '弧排文字图层', actual: '缺少图层' })
  }
  ordered.sort((a, b) => a.position - b.position)
  const actual = ordered.map(({ layer }) => layer.text).join('')
  const chars = Array.from(expected)
  if (chars.length > ordered.length && ordered.length) {
    findings.push({
      rule: 'order',
      id: ordered.at(-1).layer.id,
      expected,
      actual: actual + '（缺少字层）',
    })
  }
  ordered.forEach(({ layer, tangent, position }, i) => {
    if (layer.text !== chars[i])
      findings.push({
        rule: 'order',
        id: layer.id,
        expected: expected + ' · 第 ' + (i + 1) + ' 位 ' + (chars[i] ?? '∅'),
        actual: actual + ' · ' + layer.text,
      })
    if (i && Math.abs(position - ordered[i - 1].position) < 0.01)
      findings.push({
        rule: 'order',
        id: layer.id,
        expected: '字母沿弧线位置可区分',
        actual: '与前一字母处于同一弧长',
      })
    const wanted = wrap(tangent + offset)
    if (Math.abs(wrap(layer.angle - wanted)) > 15)
      findings.push({
        rule: 'angle',
        id: layer.id,
        expected: wanted.toFixed(1) + '°（容差 15°）',
        actual: layer.angle + '°',
      })
  })
  return findings
}

export function inspectInk(masks, area) {
  const findings = []
  for (const [i, mask] of masks.entries()) {
    if (!mask.w) continue
    const right = mask.x + mask.w,
      bottom = mask.y + mask.h
    if (
      mask.x < area.x ||
      mask.y < area.y ||
      right > area.x + area.width ||
      bottom > area.y + area.height
    ) {
      findings.push({
        rule: 'bounds',
        id: mask.id,
        expected: `印区 (${area.x},${area.y}) ${area.width}×${area.height}`,
        actual: `墨迹 (${mask.x},${mask.y}) 至 (${right},${bottom})`,
      })
    }
    for (let j = i + 1; j < masks.length; j++) {
      const above = masks[j]
      const x1 = Math.max(mask.x, above.x),
        x2 = Math.min(right, above.x + above.w)
      const y1 = Math.max(mask.y, above.y),
        y2 = Math.min(bottom, above.y + above.h)
      if (x1 >= x2 || y1 >= y2) continue
      let covered = 0
      for (let y = y1; y < y2; y++)
        for (let x = x1; x < x2; x++) {
          if (
            mask.alpha[(y - mask.y) * mask.w + x - mask.x] &&
            above.alpha[(y - above.y) * above.w + x - above.x]
          )
            covered++
        }
      if (covered)
        findings.push({
          rule: 'overlap',
          id: mask.id,
          above: above.id,
          expected: '上层不遮住该图层',
          actual: above.id + ' 覆盖 ' + covered + ' 个墨迹像素',
        })
    }
  }
  return findings
}

function csvRecords(text) {
  const records = []
  let row = [],
    field = '',
    quoted = false,
    closed = false
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === ',' || c === '\n') {
      row.push(field.trim())
      field = ''
      closed = false
      if (c === '\n') {
        if (row.length > 1 || row[0]) records.push(row)
        row = []
      }
    } else if (c === '"' && !field && !closed) quoted = true
    else if (closed || c === '"') throw Error('CSV 引号格式无效')
    else field += c
  }
  if (quoted) throw Error('CSV 引号未闭合')
  row.push(field.trim())
  if (row.length > 1 || row[0]) records.push(row)
  return records
}

export function readRoster(text) {
  const [header = [], ...records] = csvRecords(text)
  if (!['nickname', 'number'].every((k) => header.includes(k)) || new Set(header).size !== header.length)
    throw Error('表头须含 nickname、number，列名不能重复')
  if (!records.length || records.length > 30) throw Error('请输入 1–30 件团服的名单')
  const seen = new Set()
  return records.map((values, i) => {
    if (values.length > header.length) throw Error('第 ' + (i + 1) + ' 行列数超出表头')
    const cell = (k) => values[header.indexOf(k)] ?? ''
    const id = header.includes('id') ? cell('id') : String(i + 1)
    if (!id || seen.has(id)) throw Error('名单 ID 缺失或重复：第 ' + (i + 1) + ' 行')
    seen.add(id)
    return {
      id,
      ...(header.includes('size') ? { size: cell('size') } : {}),
      nickname: cell('nickname'),
      number: cell('number'),
      printedNickname: header.includes('printedNickname') ? cell('printedNickname') : cell('nickname'),
      printedNumber: header.includes('printedNumber') ? cell('printedNumber') : cell('number'),
    }
  })
}

export function rosterFindings(rows) {
  const issues = [],
    errors = rosterErrors(rows)
  for (const r of rows) {
    for (const message of errors.get(r.id)) {
      const field = message.includes('昵称') ? 'nickname' : 'number'
      issues.push({ rule: 'roster', member: r.id, field, expected: message, actual: r[field] || '空' })
    }
    for (const [field, printed] of [
      ['nickname', 'printedNickname'],
      ['number', 'printedNumber'],
    ]) {
      if (r[field] !== r[printed])
        issues.push({
          rule: 'mismatch',
          member: r.id,
          field,
          expected: r[field] || '空',
          actual: r[printed] || '空',
        })
    }
  }
  return issues
}
