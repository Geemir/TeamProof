import { badgeLabels, fieldLabels, planChange } from '/src/changes.js'
import { sizes } from '/src/proof.js'
import { markArt, picture } from '/studio-render.js'

const app = document.querySelector('#app')
const notice = document.querySelector('#notice')
const navLinks = document.querySelector('#nav-links')
const navCta = document.querySelector('#nav-cta')
const travellerLayer = document.querySelector('#traveller')
const travellerSpecimen = document.querySelector('#traveller-specimen')
const memberPath = location.pathname.startsWith('/member/') ? '/api' + location.pathname : null
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

if (!reducedMotion && !memberPath) {
  document.documentElement.classList.add('js-reveal')
}

function element(tag, text, options = {}) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  Object.assign(node, options)
  return node
}

function heading(tag, before, accent, after = '', className = '') {
  const node = element(tag, '', className ? { className } : {})
  if (before) node.append(before)
  if (accent) node.append(element('em', accent))
  if (after) node.append(after)
  return node
}

function message(text) {
  notice.hidden = !text
  notice.textContent = text
}

async function request(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || '请稍后重试')
  return result
}

function button(text, action, className = '') {
  const control = element('button', text, { type: 'button', ...(className && { className }) })
  control.addEventListener('click', event => perform(control, action, event))
  return control
}

async function perform(control, action, event) {
  event?.preventDefault()
  message('')
  control.disabled = true
  try {
    await action()
  } catch (error) {
    message(error.message || '无法完成操作，请刷新后再试')
  } finally {
    control.disabled = false
  }
}

function link(text, href, external = true, className = '') {
  const node = element('a', text, { href, ...(className && { className }) })
  if (external) {
    node.target = '_blank'
    node.rel = 'noopener noreferrer'
  }
  return node
}

const projectPath = (project, path) => '/api/projects/' + encodeURIComponent(project.id) + '/' + path

function formatChanges(changes) {
  const label = (field, value) => {
    if (field === 'proof' && value === undefined) return '原背印稿'
    if (field === 'badge') return badgeLabels[value]
    if (field === 'color') return value === 'gray' ? '石灰' : '靛蓝'
    return value || '空'
  }
  return changes.map(c => fieldLabels[c.field] + ' ' + label(c.field, c.before) + ' → ' + label(c.field, c.after)).join('，')
}

function impactText(project, change) {
  if (!change.changes.length) return ''
  const confirmed = project.members.filter(m => change.affectedIds.includes(m.id) && m.approval === '已确认').length
  return formatChanges(change.changes) + '。影响 ' + change.affectedIds.length + '/' + project.members.length +
    ' 件，其中 ' + confirmed + ' 件已有确认将失效。'
}

function garment(member, color, badge) {
  const panel = element('div', '', { className: 'garment ' + color })
  const print = element('div', '', { className: 'shirt' })
  if (badge && badge !== 'none') {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    icon.setAttribute('viewBox', '-55 -55 110 110')
    icon.setAttribute('width', '18')
    icon.setAttribute('height', '18')
    icon.setAttribute('aria-label', badgeLabels[badge])
    icon.innerHTML = markArt(badge, '#FFFFFF')
    print.append(icon)
  }
  print.append(
    element('span', member.nickname || '—', { className: 'print-name' }),
    element('strong', member.number || '—', { className: 'print-number' })
  )
  panel.append(print)
  return panel
}

function caption(name, control) {
  const label = element('label', name)
  label.append(control)
  return label
}

function select(values, current) {
  const control = element('select')
  for (const [value, label] of values) control.append(element('option', label, { value }))
  control.value = current
  return control
}

function approvalText(member) {
  return member.issues.length ? '名单需修正，' + member.approval : member.approval
}

function spreadWordmark(letters = 'TEAMPROOF', id = '') {
  const frame = element('div', '', { className: 'wordmark-frame', 'aria-hidden': 'true' })
  const row = element('div', '', { className: 'wordmark-spread', ...(id && { id }) })
  for (const ch of letters) row.append(element('span', ch))
  frame.append(row)
  return frame
}

/* ── Section 1: Hero ─────────────────────────────────────────────────── */

function buildHero(project) {
  const section = element('section', '', { className: 'hero' })
  const inner = element('div', '', { className: 'hero-inner' })

  const copy = element('div', '', { className: 'hero-copy' })
  copy.append(
    element('p', '团服印前校对与同版交付', { className: 'eyebrow' }),
    heading('h1', '每个人确认自己的团服，', '印制店收到同一个版本'),
    element(
      'p',
      '专为社团负责人、战队队长与活动统筹设计。修改单人昵称、号码或尺码，只通知对应成员重认；调整公共配色或图案时才全员复核。所有检查通过后，一次性冻结同版文件与核对清单。',
      { className: 'lede' }
    )
  )

  const actions = element('div', '', { className: 'hero-actions' })
  if (project) {
    actions.append(
      link('进入本单校对与交付', '#workspace', false, 'btn'),
      link('打开四视图编辑器与整队预检', '/studio?project=' + encodeURIComponent(project.id), true, 'btn btn-secondary')
    )
  } else {
    actions.append(
      link('打开四视图编辑器与整队预检', '/studio', true, 'btn'),
      link('了解工作流程', '#workflow', false, 'btn btn-secondary')
    )
  }
  copy.append(actions)

  const specs = element('div', '', { className: 'hero-specs' })
  const specItems = [
    ['画布基准', '600 × 550 SVG'],
    ['单单容量', '1–30 件（保留前导零）'],
    ['试点价格', '¥19.90 / 项目'],
    ['交付校验', 'SHA-256 离线清单']
  ]
  for (const [k, v] of specItems) {
    const cell = element('div', '', { className: 'spec-cell' })
    cell.append(element('span', k, { className: 'spec-label' }), element('span', v, { className: 'spec-val' }))
    specs.append(cell)
  }

  inner.append(copy, specs)
  section.append(inner, spreadWordmark('TEAMPROOF', 'hero-wordmark'))
  return section
}

/* ── Section 2: Workflow Feature Cards ───────────────────────────────── */

function buildWorkflowSection() {
  const section = element('section', '', { className: 'band', id: 'workflow' })
  const inner = element('div', '', { className: 'band-inner two-col' })

  const left = element('div', '', { className: 'col-sticky reveal' })
  left.append(
    element('p', '工作流程', { className: 'eyebrow' }),
    heading('h2', '从名单核对到工厂交付，', '一路顺畅', '', 'section-title'),
    element(
      'p',
      '不再在群聊接龙里反复发图确认。队样把名单预检、解锁发链、逐件确认与同版冻结串成清晰流程，让队长少操心，让印制店零返工。',
      { className: 'lede' }
    )
  )

  const list = element('ol', '', { className: 'feature-stack reveal' })
  const rows = [
    [
      '1',
      '核对名单与版面',
      '导入或编辑 1–30 人名单，自动保留 07 前导零并拦截 7 与 07 重号；在四视图编辑器设定禁放区并完成整队预检。',
      '实时阻断错项'
    ],
    [
      '2',
      '解锁并分发专属链接',
      '完成解锁后（支持本地模拟或爱猹收沙箱额度核销），系统为每位成员生成相互隔离的确认链接，彼此不泄露。',
      '¥19.90 / 单'
    ],
    [
      '3',
      '改稿只打扰受影响成员',
      '保存单人改动前先预告影响件数，其余人的有效确认不受影响；仅在修改公共配色或发布新四视图时触发全员复核。',
      '精确范围重认'
    ],
    [
      '4',
      '冻结并导出同版文件',
      '全员确认且预检清零后锁定修订版本，一次性导出同源 PDF、SVG、名单 CSV、打样说明与离线核对页。',
      'SHA-256 同版'
    ]
  ]
  for (const [num, title, desc, pill] of rows) {
    const li = element('li', '', { className: 'feature-card' })
    const body = element('div', '', { className: 'feature-body' })
    body.append(element('h3', title), element('p', desc))
    li.append(
      element('span', num, { className: 'feature-num' }),
      body,
      element('span', pill, { className: 'feature-pill' })
    )
    list.append(li)
  }

  inner.append(left, list)
  section.append(inner)
  return section
}

/* ── Section 3: Self-Drawing Demonstration ───────────────────────────── */

const demoVariants = [
  {
    id: 'print-area',
    label: '印区基准',
    strokeWidth: 2.5,
    note: '600 × 550 印区基准',
    path: 'M 210 112 H 430 V 338 H 210 Z M 224 126 H 416 V 324 H 224 Z M 320 112 V 338 M 210 225 H 430 M 256 176 H 384 M 274 282 H 366',
    facts: [
      ['统一采样画布', '600 × 550 SVG（1 单位对应 1 像素）'],
      ['逐层墨迹判定', '渲染实际字体与图形，忽略 Alpha < 16/255 像素'],
      ['越界自动阻断', '任意墨迹像素超出安全印区即阻止冻结']
    ]
  },
  {
    id: 'arc-curve',
    label: '弧排与遮挡',
    strokeWidth: 2.8,
    note: '弧排切线与遮挡校验',
    path: 'M 192 278 Q 254 166 320 156 Q 386 166 448 278 M 230 214 L 254 190 M 292 162 L 320 156 M 348 162 L 386 190 M 396 206 H 462 V 274 H 396 Z',
    facts: [
      ['弧排读序校验', '沿字层中心有向折线按投影弧长检查字序'],
      ['切线角度容差', '局部切线夹角允许偏差不超过 ±15°'],
      ['叠印手动复核', '按图层顺序求墨迹交集，需填写原因才可放行']
    ]
  },
  {
    id: 'diff-freeze',
    label: '局部重认与冻结',
    strokeWidth: 2.5,
    note: '局部重认与同版冻结',
    path: 'M 136 150 H 254 V 196 H 136 Z M 136 218 H 254 V 264 H 136 Z M 136 286 H 254 V 332 H 136 Z M 254 173 H 338 V 241 H 388 M 388 186 H 516 V 296 H 388 Z M 412 224 H 492 M 412 248 H 474 M 412 272 H 486',
    facts: [
      ['改稿影响预告', '修改个人条目时仅失效 1 件，其余确认保持有效'],
      ['并发版本保护', '过期页面与旧修订号提交一律以 409 拦截'],
      ['离线混版排查', '清单附每份文件 SHA-256，混入旧表秒级定位']
    ]
  }
]

function buildDemoSection() {
  const section = element('section', '', { className: 'band band-alt', id: 'demo' })
  const inner = element('div', '', { className: 'band-inner' })

  const head = element('div', '', { className: 'demo-head reveal' })
  const titleBox = element('div')
  titleBox.append(
    element('p', '预检演示', { className: 'eyebrow' }),
    heading('h2', '印前校对如何', '自动定位', '每一处风险', 'section-title'),
    element(
      'p',
      '切换下方校验视图，观察同一套几何与修订规则如何在基准画布上绘制检查路径。',
      { className: 'lede' }
    )
  )

  const variantBar = element('div', '', { className: 'variant-bar', role: 'group', 'aria-label': '选择演示模式' })
  const buttons = []

  const panel = element('div', '', { className: 'demo-panel reveal', id: 'demo-panel' })
  const stage = element('div', '', { className: 'demo-stage' })

  const svgNS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('viewBox', '0 0 640 390')
  svg.setAttribute('class', 'demo-svg')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'TeamProof 印前几何与版本校验示意')

  svg.innerHTML = `
    <g stroke="rgba(134,113,144,0.22)" stroke-width="1" fill="none">
      <rect x="24" y="24" width="592" height="342" rx="14"/>
      <line x1="24" y1="84" x2="616" y2="84"/>
      <line x1="24" y1="340" x2="616" y2="340"/>
      <line x1="320" y1="84" x2="320" y2="340" stroke-dasharray="3 5"/>
      <path d="M 262 96 Q 320 112 378 96 L 444 122 L 486 196 L 452 224 L 424 188 L 424 334 H 216 V 188 L 188 224 L 154 196 L 196 122 Z" stroke="#8FAAC5" stroke-opacity="0.55" stroke-dasharray="4 4"/>
    </g>
    <text x="44" y="60" fill="#81527C" font-family="'Plus Jakarta Sans', sans-serif" font-size="12.5" font-weight="600" id="demo-caption"></text>
    <text x="596" y="60" text-anchor="end" fill="#867190" font-family="'Plus Jakarta Sans', sans-serif" font-size="11.5" font-weight="500">1:1 示意</text>
    <text x="44" y="357" fill="#867190" font-family="ui-monospace, monospace" font-size="10.5">600 × 550 SVG</text>
    <text x="596" y="357" text-anchor="end" fill="#F573A1" font-family="'Plus Jakarta Sans', sans-serif" font-size="11.5" font-weight="600" id="demo-status">实时矢量校验</text>
    <path id="demo-active-path" class="demo-draw-path" d="" stroke-width="2.5"/>
  `

  stage.append(svg)

  const factsGrid = element('div', '', { className: 'demo-facts' })
  const factNodes = [0, 1, 2].map(() => {
    const box = element('div')
    const k = element('div', '', { className: 'demo-fact-k' })
    const v = element('div', '', { className: 'demo-fact-v' })
    box.append(k, v)
    factsGrid.append(box)
    return { k, v }
  })

  panel.append(stage, factsGrid)

  let activeIndex = 0
  let hasEntered = reducedMotion

  function drawActivePath(animate) {
    const variant = demoVariants[activeIndex]
    const pathEl = svg.querySelector('#demo-active-path')
    const captionEl = svg.querySelector('#demo-caption')
    captionEl.textContent = variant.note
    pathEl.setAttribute('d', variant.path)
    pathEl.setAttribute('stroke-width', String(variant.strokeWidth))

    variant.facts.forEach(([k, v], i) => {
      factNodes[i].k.textContent = k
      factNodes[i].v.textContent = v
    })

    const total = pathEl.getTotalLength ? pathEl.getTotalLength() : 1200
    pathEl.style.transition = 'none'
    pathEl.style.strokeDasharray = String(total)
    if (!animate || reducedMotion) {
      pathEl.style.strokeDashoffset = '0'
      return
    }
    pathEl.style.strokeDashoffset = String(total)
    pathEl.getBoundingClientRect()
    pathEl.style.transition = 'stroke-dashoffset 2s cubic-bezier(0.22, 1, 0.36, 1)'
    pathEl.style.strokeDashoffset = '0'
  }

  demoVariants.forEach((variant, index) => {
    const btn = element('button', variant.label, {
      type: 'button',
      className: 'variant-btn'
    })
    btn.setAttribute('aria-pressed', index === 0 ? 'true' : 'false')
    btn.addEventListener('click', () => {
      activeIndex = index
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', i === index ? 'true' : 'false'))
      hasEntered = true
      drawActivePath(true)
    })
    buttons.push(btn)
    variantBar.append(btn)
  })

  head.append(titleBox, variantBar)
  inner.append(head, panel)
  section.append(inner)

  requestAnimationFrame(() => {
    drawActivePath(false)
    if (!reducedMotion && 'IntersectionObserver' in window) {
      const pathEl = svg.querySelector('#demo-active-path')
      const total = pathEl.getTotalLength ? pathEl.getTotalLength() : 1200
      pathEl.style.strokeDasharray = String(total)
      pathEl.style.strokeDashoffset = String(total)
      const io = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting && !hasEntered) {
            hasEntered = true
            drawActivePath(true)
            io.unobserve(panel)
          }
        }
      }, { threshold: 0.25 })
      io.observe(panel)
    }
  })

  return section
}

/* ── Section 4: Live Organizer Workspace (Or Clean Guest Guide) ──────── */

function memberCard(project, member, index, refreshWorkspace) {
  const card = element('article', '', { className: 'card' })
  if (!project.hasPublishedProof) card.append(garment(member, project.color, project.badge))

  const info = element('div', '', { className: 'card-info' })
  const cardHead = element('div', '', { className: 'card-header' })
  const chipClass = member.ready ? 'status-chip good' : (member.issues.length ? 'status-chip error' : 'status-chip')
  cardHead.append(
    element('h3', '衣件 ' + String(index + 1).padStart(2, '0')),
    element('span', approvalText(member), { className: chipClass })
  )
  info.append(cardHead)

  if (member.issues.length) info.append(element('p', '阻断：' + member.issues.join('，'), { className: 'error' }))
  if (member.differences.length) {
    info.append(element('p', '相对上次确认：' + formatChanges(member.differences), { className: 'diff-note' }))
  }

  const form = element('form')
  const nickname = element('input', '', { value: member.nickname, maxLength: 40, autocomplete: 'off' })
  const number = element('input', '', { value: member.number, maxLength: 2, inputMode: 'numeric' })
  const size = select(sizes.map(value => [value, value]), member.size)
  const fields = element('div', '', { className: 'fields' })
  fields.append(caption('背印昵称', nickname), caption('号码', number), caption('尺码', size))
  const impact = element('p', '', { className: 'muted' })
  const save = element('button', '保存衣件', { type: 'submit', disabled: true })

  const updateImpact = () => {
    const change = planChange(project, 'member', {
      id: member.id, nickname: nickname.value, number: number.value, size: size.value
    })
    impact.textContent = impactText(project, change)
    save.disabled = !change.changes.length
  }
  form.addEventListener('input', updateImpact)
  form.addEventListener('submit', event => perform(save, async () => {
    refreshWorkspace(await request(projectPath(project, 'edit'), {
      id: member.id, nickname: nickname.value, number: number.value, size: size.value, revision: project.revision
    }))
  }, event))
  form.append(fields, impact, save)
  info.append(form)

  if (member.link) {
    const actions = element('div', '', { className: 'actions small' })
    actions.append(
      link('打开成员页', member.link),
      button('复制成员链接', async () => {
        await navigator.clipboard.writeText(new URL(member.link, location.origin).href)
        message('已复制该衣件的确认链接')
      })
    )
    info.append(actions)
  }

  card.append(info)
  return card
}

function nextStepAdvice(project, ready, conflicts) {
  if (conflicts > 0) {
    return {
      step: 1,
      title: '当前需要修正名单阻断项',
      detail: '有 ' + conflicts + ' 件存在重号、空昵称或非法号码，请先在下方衣件卡片修正并保存。'
    }
  }
  if (!project.unlocked) {
    return {
      step: 2,
      title: '当前需要解锁本单以发放成员链接',
      detail: '名单已无冲突。前往下方「确认与交付」解锁本单，即可复制每位成员的独立确认链接。'
    }
  }
  if (ready < project.members.length) {
    return {
      step: 3,
      title: '等待成员确认（已完成 ' + ready + ' / ' + project.members.length + '）',
      detail: '请将卡片中的专属链接发给对应成员；成员确认后点击「刷新确认进度」。'
    }
  }
  if (project.hasPublishedProof && !project.frozenVersion) {
    return {
      step: 4,
      title: '请执行服务端四视图预检并冻结',
      detail: '全员已确认。在下方「确认与交付」运行「检查当前四视图」，通过后即可冻结并下载整套供应商包。'
    }
  }
  if (!project.hasPublishedProof && !project.exportVersion) {
    return {
      step: 4,
      title: '已就绪，可以冻结并生成供应商文件',
      detail: '名单无错项且全员已确认。在下方点击「冻结并生成供应商文件」，锁定同版交付物。'
    }
  }
  return {
    step: 5,
    title: '已冻结交付版本 ' + (project.frozenVersion || project.exportVersion),
    detail: '可直接下载同版文件并交给印制店核对；如需继续修改，旧版交付链接仍保持不变。'
  }
}

function renderWorkspaceContent(slot, project) {
  const ready = project.members.filter(member => member.ready).length
  const conflicts = project.members.filter(member => member.issues.length).length
  const advice = nextStepAdvice(project, ready, conflicts)

  const refresh = nextProject => renderWorkspaceContent(slot, nextProject)

  const progressTrack = element('div', '', { className: 'progress-track', 'aria-label': '当前项目进度' })
  const stageLabels = ['核对名单', '解锁发链', '成员确认', '冻结交付']
  stageLabels.forEach((name, idx) => {
    const stepNo = idx + 1
    const stateClass = stepNo < advice.step ? ' is-done' : (stepNo === advice.step ? ' is-active' : '')
    const item = element('div', '', { className: 'progress-node' + stateClass })
    item.append(
      element('span', stepNo < advice.step ? '✓' : String(stepNo), { className: 'progress-dot' }),
      element('span', name)
    )
    progressTrack.append(item)
  })

  const callout = element('div', '', { className: 'guide-callout' })
  const calloutText = element('div')
  calloutText.append(
    element('strong', advice.title),
    element('p', advice.detail)
  )
  const calloutLinks = element('div', '', { className: 'actions' })
  calloutLinks.append(
    link('跳至交付区', '#delivery', false, 'btn btn-secondary'),
    link('打开四视图编辑器与整队预检', '/studio?project=' + encodeURIComponent(project.id), true, 'btn')
  )
  callout.append(calloutText, calloutLinks)

  const team = element('section', '', { className: 'summary' })
  const summaryGrid = element('div', '', { className: 'summary-grid' })
  const leftMeta = element('div')
  leftMeta.append(
    element('h2', project.name),
    element('p', project.id + '，' + project.garment + (project.id === 'TP-DEMO-01' ? '（演示样例）' : '') + '，修订 R' + String(project.revision).padStart(2, '0'), { className: 'summary-meta' })
  )
  const rightStat = element('div', '', { className: 'summary-stat' })
  rightStat.append(
    (project.hasPublishedProof ? '已确认 ' : '可交付 '),
    element('em', ready + ' / ' + project.members.length),
    ' 件'
  )
  if (conflicts) {
    rightStat.append(element('p', conflicts + ' 件名单需修正', { className: 'error' }))
  }
  summaryGrid.append(leftMeta, rightStat)
  team.append(summaryGrid)

  const design = select([['indigo', '靛蓝'], ['gray', '石灰']], project.color)
  const badge = select(Object.entries(badgeLabels), project.badge)
  const applyDesign = button('保存公共设计', async () => {
    refresh(await request(projectPath(project, 'design'), {
      color: design.value, badge: badge.value, revision: project.revision
    }))
  })
  applyDesign.disabled = true
  const designImpact = element('span', '', { className: 'muted' })
  function updateDesignImpact() {
    const change = planChange(project, 'design', { color: design.value, badge: badge.value })
    applyDesign.disabled = !change.changes.length
    designImpact.textContent = impactText(project, change)
  }
  design.addEventListener('change', updateDesignImpact)
  badge.addEventListener('change', updateDesignImpact)

  const designBar = element('div', '', { className: 'actions design-bar' })
  designBar.append(caption('公共配色', design), caption('公共图案', badge), applyDesign, designImpact)
  if (!project.hasPublishedProof) team.append(designBar)

  const toolRow = element('div', '', { className: 'actions' })
  toolRow.append(
    button('刷新确认进度', async () => refresh(await request(projectPath(project, 'project'))), 'btn-secondary')
  )
  team.append(toolRow)

  if (project.lastChange) {
    team.append(element('p', '最近修订 R' + project.lastChange.revision + '：' + formatChanges(project.lastChange.changes), { className: 'muted' }))
    const log = element('ol')
    const history = element('details')
    history.append(element('summary', '查看修订记录'), log)
    history.addEventListener('toggle', async () => {
      if (!history.open || log.childElementCount) return
      try {
        const changes = await request(projectPath(project, 'history'))
        log.replaceChildren(...changes.map(change => element(
          'li',
          '修订 R' + change.revision + '：' + formatChanges(change.changes) + '（影响 ' + change.affectedIds.length + ' 件）'
        )))
      } catch (error) {
        message(error.message)
      }
    })
    team.append(history)
  }

  const pending = project.members.filter(m => m.approval === '修改后待复核')
  if (pending.length) {
    team.append(element('p', '待重认（' + pending.length + '）：' + pending.map(m => m.nickname + ' #' + m.number).join('、'), { className: 'diff-note' }))
  }

  const rosterHead = element('div', '', { className: 'roster-head' })
  rosterHead.append(
    element('h3', '逐件名册与背印核对'),
    element('span', '编辑任意字段即可在保存前查看受影响件数', { className: 'muted' })
  )
  const list = element('section', '', { className: 'roster' })
  list.append(...project.members.map((member, index) => memberCard(project, member, index, refresh)))

  const checkout = element('section', '', { className: 'checkout', id: 'delivery' })
  const modeLabel = project.mode === 'live'
    ? '支付宝 AI 付正式收款'
    : (project.mode === 'sandbox' ? '爱猹收沙箱模式（不扣款）' : '本地模拟模式（不扣款）')
  checkout.append(
    element('p', '付款与同版交付', { className: 'eyebrow' }),
    element('h2', '确认与交付'),
    element('p', modeLabel + ' — ¥' + (project.price || '19.90') + ' / 项目（试点价）', { className: 'summary-meta' })
  )

  if (project.hasPublishedProof) {
    const reload = async () => refresh(await request(projectPath(project, 'project')))
    if (project.frozenVersion) {
      checkout.append(element('p', project.frozenVersion + ' 已冻结', { className: 'good' }))
    } else {
      const checkActions = element('div', '', { className: 'actions' })
      checkActions.append(button('检查当前四视图', async () => {
        message('正在用本机 Edge 检查当前四视图…')
        await request(projectPath(project, 'preflight'), { revision: project.revision })
        await reload()
        message('')
      }, 'btn-secondary'))
      const freeze = button('冻结已确认的四视图', async () => {
        await request(projectPath(project, 'freeze'), { revision: project.revision })
        await reload()
      })
      freeze.disabled = project.freezeBlockers.length > 0
      checkActions.append(freeze)
      checkout.append(checkActions)

      if (project.freezeBlockers.length) {
        const blockers = element('ul')
        for (const reason of project.freezeBlockers) blockers.append(element('li', reason))
        checkout.append(blockers)
      }
    }
    const report = project.inspection
    if (report && !report.error) {
      checkout.append(
        element('p', report.conclusion + '（' + report.browser + '）', { className: 'good' }),
        element('p', report.criteria, { className: 'muted' })
      )
    }
    for (const version of project.frozenProofs) {
      const wrap = element('div', '', { className: 'checkout-downloads' })
      const record = element('p')
      record.append(link('查看 ' + version + ' 四视图冻结记录', projectPath(project, 'snapshots/' + version)))
      const downloads = element('div', '', { className: 'actions' })
      for (const [name, label] of Object.entries({
        'proof.pdf': '四视图 PDF',
        'proof.svg': '四视图 SVG',
        'roster.csv': '确认名单 CSV',
        'instructions.txt': '打样说明 TXT',
        'manifest.json': '清单 JSON',
        'supplier-check.html': '离线核对页'
      })) {
        downloads.append(link('下载 ' + label, projectPath(project, 'supplier/' + version + '/' + name), false))
      }
      wrap.append(record, downloads)
      checkout.append(wrap)
    }
  }

  if (!project.unlocked) {
    const purchase = element('p')
    const unlockBar = element('div', '', { className: 'actions' })
    const btnLabel = project.mode === 'live'
      ? '前往 AI 付付款 / 核查解锁'
      : (project.mode === 'sandbox' ? '获取购买入口 / 核查权益' : '模拟付款并解锁本单')
    unlockBar.append(button(btnLabel, async () => {
      const result = await request(projectPath(project, 'unlock'), {})
      if (result.unlocked) {
        refresh(await request(projectPath(project, 'project')))
        message('本单已解锁，可以发出成员确认链接')
      } else if (result.purchaseUrl) {
        const payLink = link(
          project.mode === 'live' ? '立即打开 AI 付收银台付款' : '打开沙箱购买页',
          result.purchaseUrl,
          true,
          'btn'
        )
        purchase.replaceChildren(
          payLink,
          element('span', ' 完成支付后回到本页，再次点击上方按钮即可自动核查并解锁', { className: 'muted' })
        )
        message(project.mode === 'live' ? '请打开 AI 付收银台完成支付，完成后回来核查解锁' : '完成沙箱购买后，回到这里重新核查权益')
      } else {
        purchase.replaceChildren()
        message('当前没有可用额度或购买入口，请稍后重试')
      }
    }))
    checkout.append(unlockBar, purchase)
  } else {
    checkout.append(element('p', '✓ 本单已解锁，成员专属确认链接已生成', { className: 'good' }))
    if (project.tradeNo) {
      checkout.append(element('p', '支付宝交易号：' + project.tradeNo, { className: 'diff-note' }))
    }
    if (project.exportVersion) {
      const path = projectPath(project, 'export/' + project.exportVersion + '/')
      const wrap = element('div', '', { className: 'checkout-downloads' })
      const exportsBar = element('div', '', { className: 'actions' })
      exportsBar.append(
        link('查看可打印校对稿', path + 'proof.html'),
        link('下载校对稿 HTML', path + 'proof.html?download=1', false),
        link('下载名单 CSV', path + 'roster.csv', false),
        link('下载确认清单 JSON', path + 'manifest.json', false),
        link('下载供应商核对页', path + 'supplier-check.html', false)
      )
      wrap.append(element('p', '交付版本 ' + project.exportVersion), exportsBar)
      checkout.append(wrap)
    } else if (!project.hasPublishedProof && ready === project.members.length) {
      const freezeBar = element('div', '', { className: 'actions' })
      freezeBar.append(button('冻结并生成供应商文件', async () => {
        await request(projectPath(project, 'freeze'), { revision: project.revision })
        refresh(await request(projectPath(project, 'project')))
      }))
      checkout.append(freezeBar)
    } else if (!project.hasPublishedProof) {
      checkout.append(element('p', '名单无错项且所有人确认后，即可冻结并导出同一版本。', { className: 'muted' }))
    }
  }

  slot.replaceChildren(progressTrack, callout, team, rosterHead, list, checkout)
}

function buildWorkspaceSection(project, guestReason = '') {
  const section = element('section', '', { className: 'band workspace-band', id: 'workspace' })
  const inner = element('div', '', { className: 'band-inner' })

  inner.append(
    element('p', project ? '实操工作台' : '快速开始', { className: 'eyebrow' }),
    project
      ? heading('h2', '正在校对：', project.name, '', 'section-title')
      : heading('h2', '两种方式开始', '实际体验', '队样', 'section-title')
  )

  const slot = element('div', '', { id: 'workspace-slot' })
  if (project) {
    renderWorkspaceContent(slot, project)
  } else {
    const guide = element('div', '', { className: 'guest-guide reveal' })
    guide.append(
      element('p', guestReason || '当前页面尚未绑定组织者会话。你可以直接打开四视图编辑器体验整队预检，或通过终端输出的组织者专属链接进入实时协作工作台。', { className: 'lede' })
    )
    const rows = element('ol', '', { className: 'feature-stack' })
    const items = [
      ['1', '打开组织者入口', '运行 npm start 后，打开终端打印的组织者专属地址即可解锁本单、编辑名单并导出冻结包。', '本地持久化'],
      ['2', '体验四视图选稿', '无需登录会话即可打开四视图编辑器，导入 12 人错样 CSV 体验墨迹越界、弧排切线与叠印定位。', '立即体验'],
      ['3', '多组织同时建单', '执行 npm run create-org -- "海风社" examples/confirmation-12.csv 在同一服务下创建独立组织项目。', '最多 30 件']
    ]
    for (const [num, title, desc, pill] of items) {
      const li = element('li', '', { className: 'feature-card' })
      const body = element('div', '', { className: 'feature-body' })
      body.append(element('h3', title), element('p', desc))
      li.append(element('span', num, { className: 'feature-num' }), body, element('span', pill, { className: 'feature-pill' }))
      rows.append(li)
    }
    const actions = element('div', '', { className: 'actions' })
    actions.append(link('打开四视图编辑器与整队预检', '/studio', true, 'btn'))
    guide.append(rows, actions)
    slot.append(guide)
  }

  inner.append(slot)
  section.append(inner)
  return section
}

/* ── Section 5: Material Guarantee & Measurements ────────────────────── */

function buildMaterialAndMeasurements() {
  const material = element('section', '', { className: 'band band-alt', id: 'material' })
  const mInner = element('div', '', { className: 'band-inner two-col' })

  const mLeft = element('div', '', { className: 'col-sticky reveal' })
  mLeft.append(
    element('p', '数据同源', { className: 'eyebrow' }),
    heading('h2', '从草稿到印制店，', '同源不可混版', '', 'section-title'),
    element(
      'p',
      '预览、预检、成员确认与供应商交付共用同一组稳定成员 ID 与设计修订号。任何重复下载均按原字节输出，印制店无需联网即可核对文件完整性。',
      { className: 'lede' }
    )
  )

  const mList = element('ul', '', { className: 'feature-stack reveal' })
  const materialRows = [
    ['1', '单一数据源生成', '设计图层与名单 ID 贯穿四视图预览、服务端存证与冻结快照，杜绝图新表旧。', '同源生成'],
    ['2', '成员视图隔离', '组织者入口与成员链接按组织隔离持证访问，成员仅能查看并确认自己的那一件。', '最小权限'],
    ['3', '幂等支付核销', '爱猹收沙箱与服务端按稳定身份和核销键查询解锁，断线并发重试只核销一次。', '幂等核销'],
    ['4', '离线完整性校验', '附带纯静态核对页，拖入清单 JSON 与业务文件即可按文件名核验 SHA-256。', '零联网校验']
  ]
  for (const [num, title, desc, pill] of materialRows) {
    const li = element('li', '', { className: 'feature-card' })
    const body = element('div', '', { className: 'feature-body' })
    body.append(element('h3', title), element('p', desc))
    li.append(element('span', num, { className: 'feature-num' }), body, element('span', pill, { className: 'feature-pill' }))
    mList.append(li)
  }
  mInner.append(mLeft, mList)
  material.append(mInner)

  const meas = element('section', '', { className: 'band', id: 'measurements' })
  const measInner = element('div', '', { className: 'band-inner' })
  measInner.append(
    element('p', '技术规格', { className: 'eyebrow' }),
    heading('h2', '所有规则均有', '明确数值边界', '', 'section-title')
  )
  const measList = element('ul', '', { className: 'measurements-list reveal' })
  const specs = [
    ['原生四视图画布', '逐层渲染实际 SVG 字体、图形与旋转的统一采样画布', '600 × 550 px'],
    ['单项目名单规模', '支持 UTF-8 CSV，尺码覆盖 XS 至 2XL', '1–30 件'],
    ['弧排切线容差', '沿字层中心有向折线按投影弧长读字，局部切线最大允许偏差', '±15°'],
    ['墨迹采样阈值', '边界越界与上层遮挡按像素采样计算，忽略低于该透明度的像素', '16 / 255'],
    ['可选模型限额', '单项目最多发起模型排版候选请求次数与单次请求超时限制', '10 次 / 8 s'],
    ['试点单项目价格', '单项目解锁（最多 30 件，含修订追踪与同版供应商包下载）', '¥19.90'],
    ['运行环境依赖', '纯原生 Node.js HTTP 与文件持久化，无需安装第三方 npm 包', 'Node ≥ 22']
  ]
  for (const [label, desc, val] of specs) {
    const li = element('li', '', { className: 'spec-row' })
    li.append(
      element('span', label, { className: 'spec-row-label' }),
      element('p', desc, { className: 'spec-row-desc' }),
      element('span', val, { className: 'spec-row-val' })
    )
    measList.append(li)
  }
  measInner.append(measList)
  meas.append(measInner)

  return [material, meas]
}

/* ── Section 6: Close & Cropped Wordmark ─────────────────────────────── */

function buildCloseSection(project) {
  const footer = element('footer', '', { className: 'close-band' })
  const top = element('div', '', { className: 'close-top reveal' })

  const copy = element('div', '', { className: 'close-copy' })
  copy.append(
    heading('h2', '在下一次团服下单前，把每一件', '先核对清楚'),
    element(
      'p',
      '本地持久化与离线 SHA-256 清单核验。默认试单与仓库样例均使用虚构数据，最终量产工艺与面料由印制店确认。',
      { className: 'fine-print' }
    )
  )

  const actions = element('div', '', { className: 'close-actions' })
  actions.append(
    link('打开四视图编辑器与整队预检', project ? '/studio?project=' + encodeURIComponent(project.id) : '/studio', true, 'btn'),
    link(project ? '查看本单交付' : '回到顶部', project ? '#delivery' : '#top', false, 'btn btn-secondary')
  )
  top.append(copy, actions)

  const strip = element('div', '', { className: 'footer-strip' })
  strip.append(
    element('span', '队样 TeamProof'),
    element('span', '四视图印前校对与同版交付'),
    element('span', 'Payathon 2026')
  )

  footer.append(top, strip, spreadWordmark('TEAMPROOF', 'close-wordmark'))
  return footer
}

/* ── Reversible Scroll Motion & One-Shot Entry Reveals ───────────────── */

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

const travellerStops = [
  { p: 0.0,  x: 74, y: 45, rot: -5, scale: 1.0,  opacity: 1.0 },
  { p: 0.52, x: 23, y: 74, rot: 4,  scale: 0.78, opacity: 0.94 },
  { p: 0.88, x: 18, y: 79, rot: 6,  scale: 0.70, opacity: 0.0 }
]

function sampleTraveller(progress) {
  if (progress <= travellerStops[0].p) return travellerStops[0]
  const last = travellerStops[travellerStops.length - 1]
  if (progress >= last.p) return last
  for (let i = 0; i < travellerStops.length - 1; i++) {
    const a = travellerStops[i]
    const b = travellerStops[i + 1]
    if (progress >= a.p && progress <= b.p) {
      const t = smoothstep((progress - a.p) / (b.p - a.p))
      return {
        x: lerp(a.x, b.x, t),
        y: lerp(a.y, b.y, t),
        rot: lerp(a.rot, b.rot, t),
        scale: lerp(a.scale, b.scale, t),
        opacity: lerp(a.opacity, b.opacity, t)
      }
    }
  }
  return last
}

function initScrollAndReveals() {
  if (reducedMotion || memberPath) return

  const reveals = document.querySelectorAll('.reveal')
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          io.unobserve(entry.target)
        }
      }
    }, { threshold: 0.04 })
    reveals.forEach(node => io.observe(node))
  } else {
    reveals.forEach(node => node.classList.add('is-visible'))
  }

  const heroWordmark = document.querySelector('#hero-wordmark')
  const heroLetters = heroWordmark ? Array.from(heroWordmark.children) : []
  const centerIdx = (heroLetters.length - 1) / 2
  let ticking = false

  function updateMotion() {
    ticking = false
    const y = window.scrollY
    const vh = Math.max(window.innerHeight, 600)
    const vw = window.innerWidth

    if (travellerLayer && travellerSpecimen && vw > 980) {
      const progress = y / (vh * 1.15)
      const state = sampleTraveller(progress)
      const px = (state.x / 100) * vw
      const py = (state.y / 100) * vh
      travellerSpecimen.style.transform =
        `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${state.rot.toFixed(2)}deg) scale(${state.scale.toFixed(3)})`
      travellerLayer.style.opacity = state.opacity.toFixed(3)
      travellerLayer.style.visibility = state.opacity <= 0.005 ? 'hidden' : 'visible'
    } else if (travellerLayer) {
      travellerLayer.style.opacity = '0'
      travellerLayer.style.visibility = 'hidden'
    }

    if (heroLetters.length) {
      const heroProgress = Math.max(0, Math.min(1.2, y / (vh * 0.78)))
      const spreadX = heroProgress * Math.min(vw * 0.032, 42)
      const sinkY = heroProgress * 46
      heroLetters.forEach((span, idx) => {
        const offset = (idx - centerIdx) * spreadX
        span.style.transform = `translate3d(${offset.toFixed(1)}px, ${sinkY.toFixed(1)}px, 0)`
      })
    }
  }

  function onScroll() {
    if (!ticking) {
      ticking = true
      requestAnimationFrame(updateMotion)
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
  updateMotion()
}

/* ── Page Renderers ──────────────────────────────────────────────────── */

function renderLandingPage(project, guestReason = '') {
  if (project) {
    navCta.textContent = '查看本单交付'
    navCta.href = '#delivery'
    navCta.removeAttribute('target')
  } else {
    navCta.textContent = '四视图编辑器'
    navCta.href = '/studio'
  }

  const [material, measurements] = buildMaterialAndMeasurements()
  app.replaceChildren(
    buildHero(project),
    buildWorkflowSection(),
    buildDemoSection(),
    buildWorkspaceSection(project, guestReason),
    material,
    measurements,
    buildCloseSection(project)
  )
  initScrollAndReveals()
}

function renderMember(result) {
  if (travellerLayer) travellerLayer.hidden = true
  if (navLinks) navLinks.hidden = true
  if (navCta) {
    navCta.textContent = '成员专属确认页'
    navCta.href = '#top'
  }

  const { member } = result
  const shell = element('div', '', { className: 'member-shell' })
  const card = element('section', '', { className: 'member-view' })

  card.append(
    element('p', '成员专属确认单', { className: 'eyebrow' }),
    heading('h1', '确认我的', '团服印字'),
    element('p', result.team + ' — ' + result.garment, { className: 'summary-meta' })
  )

  const guide = element('div', '', { className: 'guide-callout' })
  guide.append(
    element('div', '请核对下方衣件视图、背印昵称、号码与尺码。确认后该版本将被锁定；若组织者后续改稿，此页会提示差异并要求重新确认。')
  )
  card.append(guide)

  if (result.design) {
    card.append(element('p', '已发布四视图（设计版本 ' + result.designVersion + '）', { className: 'muted' }))
    const gallery = element('div', '', { className: 'proof-views' })
    for (const [side, label] of Object.entries({ front: '正面', back: '背面', left: '左袖', right: '右袖' })) {
      const figure = element('figure')
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 600 550')
      svg.setAttribute('role', 'img')
      svg.setAttribute('aria-label', label)
      svg.innerHTML = picture(side, result.design, 'member-' + side + '-')
      figure.append(element('figcaption', label), svg)
      gallery.append(figure)
    }
    card.append(gallery)
  } else {
    card.append(garment(member, result.color, result.badge))
  }

  card.append(
    element('h2', member.nickname + ' / ' + member.number + ' / ' + member.size + ' 码'),
    element('p', approvalText(member), { className: member.ready ? 'good' : (member.issues.length ? 'error' : 'muted') })
  )
  if (member.issues.length) {
    card.append(element('p', member.issues.join('，') + '，请联系队长修改。', { className: 'error' }))
  }
  if (member.differences.length) {
    card.append(element('p', '相对上次确认：' + formatChanges(member.differences), { className: 'diff-note' }))
  }

  const actions = element('div', '', { className: 'member-actions' })
  if (!member.ready && !member.issues.length) {
    actions.append(button('确认这一版', async () => {
      renderMember(await request(memberPath, { preview: member.preview }))
    }))
  }
  actions.append(button('刷新预览', async () => renderMember(await request(memberPath)), 'btn-secondary'))
  card.append(actions)

  shell.append(card)
  app.replaceChildren(shell)
}

try {
  if (memberPath) {
    renderMember(await request(memberPath))
  } else {
    let project = await request('/api/project')
    if (new URLSearchParams(location.search).get('paid') === '1' && !project.unlocked) {
      try {
        const res = await request(projectPath(project, 'unlock'), {})
        if (res.unlocked) {
          project = await request('/api/project')
          message('支付成功，本单已解锁')
        }
      } catch {}
    }
    renderLandingPage(project)
  }
} catch (error) {
  if (memberPath) {
    if (travellerLayer) travellerLayer.hidden = true
    const shell = element('div', '', { className: 'member-shell' })
    const box = element('section', '', { className: 'member-view' })
    box.append(
      element('p', '链接状态', { className: 'eyebrow' }),
      element('h1', '团服确认链接'),
      element('p', error.message || '请向组织者确认该链接是否已解锁或有效。', { className: 'error' })
    )
    shell.append(box)
    app.replaceChildren(shell)
    message(error.message)
  } else {
    renderLandingPage(null, error.message)
  }
}
