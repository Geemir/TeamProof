import {
  openStudioDraft,
  readProject,
  buildLayout,
  checkBoxes,
  validBrief,
  manualLayouts,
} from '/src/studio.js'
import { picture } from '/studio-render.js'
import { mountPreflight } from '/preflight-panel.js'

const $ = (id) => document.getElementById(id)
const {namespace, projectId, published, revision: openedRevision} =
  await fetch('/api/studio/context').then(response => response.json())
const intendedProject = new URLSearchParams(location.search).get('project')
const canPublish = projectId && (!intendedProject || intendedProject === projectId)
const storageKey = namespace + 'teamproof.studio.v1'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
let revision = 0
let svgCount = 0
const info = (message) => {
  $('notice').textContent = message
}

const context = { published, revision: openedRevision }
let draft
try {
  draft = openStudioDraft(context, JSON.parse(localStorage.getItem(storageKey)))
} catch {
  draft = openStudioDraft(context)
  info('未能读取本机草稿，已打开项目初始稿')
}
let { project, baseRevision, orderId, bindings: initialBindings } = draft
let currentRevision = openedRevision

function saveDraft() {
  localStorage.setItem(storageKey, JSON.stringify({ orderId, project, baseRevision, bindings: preflight.bindings() }))
}
const preflight = mountPreflight(() => ({ project, orderId, namespace }), saveDraft)

function showTarget() {
  const version = n => 'R' + String(n).padStart(2, '0')
  $('target').textContent = canPublish ? '目标项目 ' + projectId + ' · 当前修订 ' + version(currentRevision) +
    (baseRevision === null ? ' · 此草稿缺少基准修订' : ' · 草稿依据修订 ' + version(baseRevision)) :
    '本机草稿。请从目标项目的组织者页面进入以发布。'
  $('review').hidden = !canPublish || baseRevision === currentRevision
  $('review').textContent = '已按 ' + version(currentRevision) + ' 重新校对当前草稿'
  $('publish').hidden = !canPublish
  $('publish').disabled = !canPublish || baseRevision === null
}
$('review').onclick = () => {
  baseRevision = currentRevision
  showTarget()
  keep('已记录校对基准。确认后可发布当前草稿。')
}
$('publish').onclick = async () => {
  if (!canPublish || baseRevision === null) return
  $('publish').disabled = true
  try {
    const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/publish-proof', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: baseRevision, design: project, bindings: preflight.bindings() })
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.error)
    baseRevision = result.revision
    currentRevision = result.revision
    keep('成员校对稿已发布')
  } catch (error) { info(error.message) }
  finally { showTarget() }
}

function keep(message) {
  preflight.designChanged()
  try {
    saveDraft()
    info(message)
  } catch {
    info(message + '。本机存储空间不足，请下载项目文件')
  }
}

function clearChoices() {
  revision++
  $('choices').replaceChildren()
}

function readBrief() {
  const raw = $('zone').value.trim()
  let zone = null
  if (raw) {
    const fields = raw.split(/[,，]/).map((s) => s.trim())
    if (fields.length !== 4 || fields.some((s) => !s)) throw Error('禁放区需填写横坐标、纵坐标、宽和高')
    const [x, y, width, height] = fields.map(Number)
    zone = { x, y, width, height }
  }
  const brief = { direction: $('direction').value, gap: $('gap').valueAsNumber, zone }
  if (!validBrief(brief)) throw Error('请检查字距和禁放区。画布宽 600、高 550')
  return brief
}

function showPreview(container, design, zone) {
  const view = $('view').value
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 600 550')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', $('view').selectedOptions[0].textContent + '半拉链团服')
  svg.innerHTML = picture(view, design, 'scene' + ++svgCount + '-', true)
  container.replaceChildren(svg)
  const boxes = Array.from(svg.querySelectorAll('[data-id]'), (group) => {
    const b = group.getBBox()
    const matrix = group.transform.baseVal.consolidate().matrix
    const corners = [
      [b.x, b.y],
      [b.x + b.width, b.y],
      [b.x, b.y + b.height],
      [b.x + b.width, b.y + b.height],
    ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
    const xs = corners.map((p) => p.x),
      ys = corners.map((p) => p.y)
    return {
      id: group.dataset.id,
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    }
  })
  if (zone) {
    const rect = document.createElementNS(ns, 'rect')
    for (const [k, v] of Object.entries(zone)) rect.setAttribute(k, v)
    rect.setAttribute('fill', '#bd382622')
    rect.setAttribute('stroke', '#a83c24')
    svg.append(rect)
  }
  const issues = checkBoxes(boxes, zone)
  const result = document.createElement('p')
  result.textContent = issues.length
    ? issues.map((i) => i.id + ' · ' + i.reason).join('；')
    : '通过画布边界和禁放区预检'
  container.append(result)
  return issues
}

function currentLayer() {
  return project.views[$('view').value].find((e) => e.id === $('layer').value)
}

function fillEditor() {
  const e = currentLayer()
  for (const field of $('edit').elements) field.disabled = !e
  $('text-row').hidden = e?.kind !== 'text'
  if (!e) return
  $('text').value = e.text ?? ''
  for (const field of ['x', 'y', 'size', 'angle']) $(field).value = e[field]
}

function drawOriginal() {
  let zone = null
  try {
    zone = readBrief().zone
  } catch {
    /* An incomplete field is checked on submission. */
  }
  showPreview($('original'), project, zone)
}

function refresh(selectedId) {
  clearChoices()
  const layers = project.views[$('view').value]
  $('layer').replaceChildren(...layers.map((e) => new Option(e.name || e.id, e.id)))
  if (layers.some((e) => e.id === selectedId)) $('layer').value = selectedId
  $('selection').replaceChildren()
  for (const e of layers.filter((e) => e.kind === 'text')) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.value = e.id
    input.checked = true
    label.append(input, e.name || e.id)
    $('selection').append(label)
  }
  fillEditor()
  drawOriginal()
  preflight.syncView()
}

$('file').onchange = async (event) => {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  try {
    const parsed = readProject(JSON.parse(await file.text()))
    project = parsed
    orderId = uuid.test(parsed.teamproofOrderId) ? parsed.teamproofOrderId : crypto.randomUUID()
    $('zone').value = ''
    refresh()
    keep('已导入四视图项目')
  } catch (error) {
    info('导入失败：' + error.message)
  }
}
$('save').onclick = () => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ ...project, teamproofOrderId: orderId }, null, 2)], {
      type: 'application/json',
    }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = 'TeamProof-' + orderId + '.project.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
$('view').onchange = () => {
  $('zone').value = ''
  refresh()
}
$('layer').onchange = fillEditor
$('edit').oninput = clearChoices
$('edit').onsubmit = (event) => {
  event.preventDefault()
  const e = currentLayer()
  if (!e) return
  for (const key of ['x', 'y', 'size', 'angle']) e[key] = $(key).valueAsNumber
  if (e.kind === 'text') e.text = $('text').value
  refresh(e.id)
  keep('图层修改已保存')
}
$('brief').oninput = () => {
  clearChoices()
  drawOriginal()
}
$('brief').onsubmit = async (event) => {
  event.preventDefault()
  clearChoices()
  const started = revision
  const view = $('view').value
  try {
    const brief = readBrief()
    const ids = Array.from($('selection').querySelectorAll(':checked'), (node) => node.value)
    if (!ids.length) throw Error('请至少选择一个文字图层')
    let layouts = manualLayouts
    let message = '手选模板，当前稿保留至选用后'
    if (event.submitter?.value === 'model') {
      info('正在生成候选…')
      const layers = project.views[view]
        .filter((e) => ids.includes(e.id))
        .map(({ x, y, size }) => ({ x, y, size }))
      try {
        const r = await fetch('/api/studio/candidates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId, brief, layers }),
        })
        if (!r.ok) throw Error()
        const result = await r.json()
        layouts = result.layouts
        message = result.reason
      } catch {
        message = '模型服务不可用，已提供手选模板'
      }
    }
    if (started !== revision) return
    info(message)
    for (const layout of layouts) {
      const proposal = buildLayout(project, view, ids, brief, layout)
      const card = document.createElement('section')
      const title = document.createElement('h2')
      title.textContent = layout.name
      const preview = document.createElement('div')
      const choose = document.createElement('button')
      choose.textContent = '选用此稿'
      card.append(title, preview, choose)
      $('choices').append(card)
      const issues = showPreview(preview, proposal, brief.zone)
      choose.disabled = issues.length > 0
      choose.onclick = () => {
        if (started !== revision) return
        project = readProject(proposal)
        refresh()
        keep('已选用「' + layout.name + '」')
      }
    }
  } catch (error) {
    if (started === revision) info(error.message)
  }
}
refresh()
if (initialBindings) preflight.useBindings(initialBindings)
showTarget()
