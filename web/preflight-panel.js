import { readRoster } from '/src/preflight.js'
import { views, personalized } from '/src/studio.js'
import { picture } from './studio-render.js'
import { defaultAreas, inspectProject } from './inspect-print.js'

const $ = (id) => document.getElementById(id)
const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text })
const names = { front: '正面', back: '背面', left: '左侧', right: '右侧' }
const labels = {
  bounds: '印区越界',
  overlap: '上层遮挡',
  order: '弧排读序',
  angle: '字母朝向',
  'missing-layer': '图层缺失',
  binding: '衣件图层绑定',
  roster: '名单',
  mismatch: '印字与名单不一致',
  stale: '确认过期',
}
const initialCSV = 'id,nickname,number\nm01,LIN,07\nm02,KAI,12\nm03,MIO,21'

function areaValues(raw) {
  const fields = raw.split(/[,，]/).map((x) => x.trim())
  const [x, y, width, height] = fields.map(Number)
  if (
    fields.length !== 4 ||
    fields.some((x) => !x || !Number.isFinite(Number(x))) ||
    x < 0 ||
    y < 0 ||
    width <= 0 ||
    height <= 0 ||
    x + width > 600 ||
    y + height > 550
  )
    throw Error('印区须在 600 × 550 画布内，并有正的宽和高')
  return { x, y, width, height }
}

export function mountPreflight(getStudio, saveStudio) {
  let key,
    cfg,
    result,
    rows = [],
    epoch = 0,
    selection = null
  const view = () => $('view').value
  const say = (text) => {
    $('pf-status').textContent = text
  }
  function persist() {
    try {
      saveStudio()
      localStorage.setItem(key, JSON.stringify(cfg))
    } catch {
      say('本机存储不可用，本次记录仅保留在当前页面')
    }
  }
  function invalidate() {
    epoch++
    result = null
    selection = null
    for (const id of ['pf-issues', 'pf-preview', 'pf-members', 'pf-location']) $(id).replaceChildren()
    $('pf-confirm').hidden = true
    say('当前数据待预检')
  }
  function load() {
    const { orderId, project, namespace } = getStudio()
    const next = namespace + 'teamproof.preflight.v1.' + orderId
    if (next === key) return
    key = next
    let saved
    try {
      saved = JSON.parse(localStorage.getItem(key))
    } catch {}
    cfg = {
      csv: initialCSV,
      areas: Object.fromEntries(views.map((v) => [v, Object.values(defaultAreas[v]).join(',')])),
      arcs: {},
      bindings: { nickname: 'name', number: 'number' },
      approvals: {},
      waivers: {},
      ...saved,
    }
    if (!saved && project.views.front.some((e) => e.id === 'ch-0')) {
      cfg.arcs.front = {
        expected: 'TIDE',
        ids: ['ch-0', 'ch-1', 'ch-2', 'ch-3'],
        points: [0, 1, 2, 3].map((i) => ({ x: 340, y: 350 - i * 35 })),
        offset: 90,
      }
    }
    $('pf-csv').value = cfg.csv
    invalidate()
  }
  function syncView() {
    load()
    const arc = cfg.arcs[view()]
    $('pf-word').value = arc?.expected ?? ''
    $('pf-offset').value = arc?.offset ?? 0
    $('pf-area').value = cfg.areas[view()]
    $('pf-arc-note').textContent = arc
      ? '已记录基准：' + arc.expected + '，共 ' + arc.ids.length + ' 个字层'
      : '当前视图尚未指定弧排'
    for (const field of ['nickname', 'number']) {
      const select = $('pf-' + field)
      select.replaceChildren(
        new Option('选择图层', ''),
        ...getStudio()
          .project.views.back.filter((e) => e.kind === 'text')
          .map((e) => new Option(e.name + ' · ' + e.id, e.id)),
      )
      select.value = cfg.bindings[field]
    }
  }
  function change() {
    invalidate()
    persist()
  }
  $('pf-area').oninput = () => {
    cfg.areas[view()] = $('pf-area').value
    change()
  }
  $('pf-csv').oninput = () => {
    cfg.csv = $('pf-csv').value
    change()
  }
  $('pf-file').onchange = async (e) => {
    const [file] = e.target.files
    e.target.value = ''
    if (!file) return
    try {
      const csv = await file.text()
      readRoster(csv)
      cfg.csv = csv
      $('pf-csv').value = csv
      change()
    } catch (error) {
      say('导入失败：' + error.message)
    }
  }
  for (const field of ['nickname', 'number'])
    $('pf-' + field).onchange = (e) => {
      cfg.bindings[field] = e.target.value
      change()
    }
  $('pf-baseline').onclick = () => {
    const ids = Array.from($('selection').querySelectorAll(':checked'), (node) => node.value)
    const layers = getStudio().project.views[view()].filter((e) => ids.includes(e.id))
    const expected = $('pf-word').value,
      offset = $('pf-offset').valueAsNumber
    if (
      layers.length < 2 ||
      !expected.trim() ||
      !Number.isFinite(offset) ||
      layers.some((e) => Array.from(e.text).length !== 1)
    )
      return say('请勾选至少两个单字图层，填写目标字串与角度')
    const points = layers.map(({ x, y }) => ({ x, y }))
    if (points.some((p, i) => i && p.x === points[i - 1].x && p.y === points[i - 1].y))
      return say('基准曲线的相邻字母中心不能重合')
    const direction = $('direction').value
    const axis = ['up', 'down'].includes(direction) ? 'y' : 'x'
    if ((points.at(-1)[axis] - points[0][axis]) * (['up', 'left'].includes(direction) ? -1 : 1) < 0)
      points.reverse()
    cfg.arcs[view()] = { expected, offset, ids, points }
    change()
    syncView()
  }
  $('pf-clear-arc').onclick = () => {
    delete cfg.arcs[view()]
    change()
    syncView()
  }
  function outstanding(i) {
    return !(i.rule === 'overlap' && cfg.waivers[i.waiver]?.trim())
  }
  function findings() {
    const all = [...result.issues]
    for (const row of rows) {
      const saved = Object.hasOwn(cfg.approvals, row.id) ? cfg.approvals[row.id] : null
      if (saved && saved !== result.receipts.get(row.id))
        all.push({
          rule: 'stale',
          view: 'back',
          member: row.id,
          id: cfg.bindings.nickname,
          expected: '当前版本确认',
          actual: '设计或本人条目已变更',
        })
    }
    return all
  }
  function locate(member, side, id, above) {
    selection = { member, side, id, above }
    const row = rows.find((r) => r.id === member)
    const current = getStudio().project
    const design = personalized(current, row, cfg.bindings)
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 600 550')
    svg.innerHTML = picture(side, design, 'inspect-preview-', true)
    $('pf-preview').replaceChildren(svg)
    const outline = (box, color, transform) => {
      const rect = document.createElementNS(ns, 'rect')
      for (const k of ['x', 'y', 'width', 'height']) rect.setAttribute(k, box[k])
      rect.setAttribute('fill', 'none')
      rect.setAttribute('stroke', color)
      rect.setAttribute('stroke-width', '2')
      rect.setAttribute('pointer-events', 'none')
      if (transform) rect.setAttribute('transform', transform)
      svg.append(rect)
    }
    outline(areaValues(cfg.areas[side]), '#637467')
    for (const [target, color] of [
      [id, '#a83c24'],
      [above, '#235ca8'],
    ]) {
      if (!target) continue
      const g = svg.querySelector('[data-id="' + CSS.escape(target) + '"]')
      if (g) {
        const b = g.getBBox()
        outline(
          { x: b.x - 3, y: b.y - 3, width: Math.max(7, b.width + 6), height: Math.max(7, b.height + 6) },
          color,
          g.getAttribute('transform'),
        )
      }
    }
    for (const btn of $('pf-members').children)
      btn.setAttribute('aria-pressed', String(btn.dataset.member === member))
    for (const btn of $('pf-issues').querySelectorAll('button[data-layer]')) {
      btn.setAttribute(
        'aria-current',
        String(
          btn.dataset.view === side &&
            btn.dataset.member === (member ?? '') &&
            (btn.dataset.layer === id || btn.dataset.above === id),
        ),
      )
    }
    $('pf-location').textContent =
      (row ? '名单第 ' + (rows.indexOf(row) + 1) + ' 行 · ' + (row.nickname || '缺昵称') : '全队') +
      ' · ' +
      names[side] +
      ' · ' +
      id +
      (above ? '（遮挡层 ' + above + '）' : '')
    svg.onclick = (e) => {
      const g = e.target.closest('[data-id]')
      if (g) locate(member, side, g.dataset.id)
    }
    $('pf-confirm').hidden = !row
    $('pf-confirm').disabled =
      !row ||
      cfg.approvals[row.id] === result.receipts.get(row.id) ||
      result.issues.some((i) => outstanding(i) && (!i.member || i.member === member))
  }
  function render() {
    const all = findings(),
      issues = $('pf-issues'),
      members = $('pf-members')
    issues.replaceChildren()
    members.replaceChildren()
    const count = all.filter(outstanding).length
    say(
      '已检查 ' +
        rows.length +
        ' 件 · ' +
        count +
        ' 个阻断项 · ' +
        (all.length - count) +
        ' 个已说明叠印',
    )
    for (const item of all) {
      const index = rows.findIndex((r) => r.id === item.member)
      const btn = element(
        'button',
        (index < 0 ? '全队' : '名单第 ' + (index + 1) + ' 行') +
          ' · ' +
          names[item.view] +
          ' · ' +
          labels[item.rule] +
          ' · ' +
          item.id,
      )
      Object.assign(btn.dataset, {
        layer: item.id,
        member: item.member ?? '',
        view: item.view,
        above: item.above ?? '',
      })
      btn.onclick = () => locate(item.member, item.view, item.id, item.above)
      const li = element('li', '')
      li.append(btn, ' 期望：' + item.expected + '；实测：' + item.actual)
      if (item.rule === 'overlap') {
        if (!outstanding(item)) {
          li.append(' · 叠印说明：' + cfg.waivers[item.waiver])
          const revoke = element('button', '撤回说明')
          revoke.onclick = () => {
            delete cfg.waivers[item.waiver]
            persist()
            render()
          }
          li.append(revoke)
        } else {
          const input = element('input', '')
          input.placeholder = '有意叠印的原因'
          input.setAttribute('aria-label', input.placeholder)
          const accept = element('button', '记录叠印说明')
          accept.onclick = () => {
            if (!input.value.trim()) {
              input.focus()
              say('请先填写叠印原因')
              return
            }
            cfg.waivers[item.waiver] = input.value.trim()
            persist()
            render()
          }
          li.append(input, accept)
        }
      }
      issues.append(li)
    }
    for (const [i, row] of rows.entries()) {
      const confirmed = cfg.approvals[row.id] === result.receipts.get(row.id)
      const b = element(
        'button',
        i + 1 + ' · ' + (row.nickname || '缺昵称') + ' · ' + (confirmed ? '已确认' : '待确认'),
      )
      b.dataset.member = row.id
      b.onclick = () => locate(row.id, 'back', cfg.bindings.nickname)
      members.append(b)
    }
    if (selection) locate(selection.member, selection.side, selection.id, selection.above)
  }
  $('pf-confirm').onclick = () => {
    if (!result || $('pf-confirm').disabled || !selection?.member) return
    // 自定义 CSV ID（含 __proto__）一律作普通键保存。
    cfg.approvals = { ...cfg.approvals, [selection.member]: result.receipts.get(selection.member) }
    persist()
    render()
  }
  $('pf-run').onclick = async () => {
    invalidate()
    const run = epoch
    try {
      const project = getStudio().project
      const areas = Object.fromEntries(views.map((v) => [v, areaValues(cfg.areas[v])]))
      rows = readRoster(cfg.csv)
      say('正在按实际图层检查四视图和逐件背印…')
      const report = await inspectProject(project, { ...cfg, areas }, rows, () => run === epoch)
      if (run !== epoch) return
      result = report
      render()
    } catch (error) {
      if (run === epoch) say('预检未完成：' + error.message)
    }
  }
  return {
    syncView,
    bindings: () => ({ ...cfg.bindings }),
    useBindings(bindings) {
      cfg.bindings = { ...bindings }
      invalidate()
      syncView()
    },
    designChanged() {
      invalidate()
      syncView()
    },
  }
}
