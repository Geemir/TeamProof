import { badgeLabels, fieldLabels, planChange } from '/src/changes.js'
import { sizes } from '/src/proof.js'
import { markArt, picture } from '/studio-render.js'

const app = document.querySelector('#app')
const notice = document.querySelector('#notice')
const memberPath = location.pathname.startsWith('/member/') ? '/api' + location.pathname : null

function element(tag, text, options = {}) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  Object.assign(node, options)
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
  if (!response.ok) throw Object.assign(new Error(result.error || '请稍后重试'), { status: response.status })
  return result
}

function button(text, action) {
  const control = element('button', text, { type: 'button' })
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

function link(text, href, external = true) {
  const node = element('a', text, { href })
  if (external) {
    node.target = '_blank'
    node.rel = 'noopener noreferrer'
  }
  return node
}

const projectPath = (project,path) => '/api/projects/' + encodeURIComponent(project.id) + '/' + path

function formatChanges(changes) {
  const label = (field,value) => {
    if (field === 'proof' && value === undefined) return '原背印稿'
    if (field === 'badge') return badgeLabels[value]
    if (field === 'color') return value === 'gray' ? '石灰' : '靛蓝'
    return value || '空'
  }
  return changes.map(c => fieldLabels[c.field] + ' ' + label(c.field,c.before) + ' → ' + label(c.field,c.after)).join('，')
}

function impactText(project,change) {
  if (!change.changes.length) return ''
  const confirmed = project.members.filter(m => change.affectedIds.includes(m.id) && m.approval === '已确认').length
  return formatChanges(change.changes) + '。影响 ' + change.affectedIds.length + '/' + project.members.length +
    ' 件，其中 ' + confirmed + ' 件已有确认将失效。'
}

function garment(member, color, badge) {
  const panel = element('div', '', { className: 'garment ' + color })
  const print = element('div', '', { className: 'shirt' })
  if (badge && badge !== 'none') {
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg')
    icon.setAttribute('viewBox','-55 -55 110 110')
    icon.setAttribute('width','18')
    icon.setAttribute('height','18')
    icon.setAttribute('aria-label',badgeLabels[badge])
    icon.innerHTML=markArt(badge,'white')
    print.append(icon)
  }
  print.append(
    element('span', member.nickname || '—', { className: 'print-name' }),
    element('strong', member.number || '—', { className: 'print-number' })
  )
  panel.append(print)
  return panel
}

function hero(subtitle = '下单前核对背印。改稿后只通知需要重认的人。') {
  const panel = element('section', '', { className: 'hero' })
  panel.append(
    element('h1', '每个人确认自己的团服，印制店收到同一个确认版本。'),
    element('p', subtitle)
  )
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
  return member.issues.length ? '名单需修正 · ' + member.approval : member.approval
}

function memberCard(project, member, index) {
  const card = element('article', '', { className: 'card' })
  const info = element('div', '', { className: 'card-info' })
  info.append(element('h3', '衣件 ' + String(index + 1).padStart(2, '0')),
    element('p', approvalText(member), { className: member.ready ? 'good' : 'muted' }))
  if (member.issues.length) info.append(element('p', member.issues.join(' · '), { className: 'error' }))
  if (member.differences.length) info.append(element('p','相对上次确认：'+formatChanges(member.differences)))

  const form = element('form')
  const nickname = element('input', '', { value: member.nickname, maxLength: 40, autocomplete: 'off' })
  const number = element('input', '', { value: member.number, maxLength: 2, inputMode: 'numeric' })
  const size = select(sizes.map(value => [value, value]), member.size)
  const fields = element('div', '', { className: 'fields' })
  fields.append(caption('背印昵称', nickname), caption('号码', number), caption('尺码', size))
  const impact = element('p', '', { className: 'muted' })
  const save = element('button', '保存衣件', { type: 'submit', disabled: true })
  const updateImpact = () => {
    const change = planChange(project,'member',{id:member.id,nickname:nickname.value,number:number.value,size:size.value})
    impact.textContent = impactText(project,change)
    save.disabled = !change.changes.length
  }
  form.addEventListener('input', updateImpact)
  form.addEventListener('submit', event => perform(save, async () => {
    renderOrganizer(await request(projectPath(project,'edit'), {
      id: member.id, nickname: nickname.value, number: number.value, size: size.value, revision: project.revision
    }))
  }, event))
  form.append(fields, impact, save)
  info.append(form)

  if (member.link) {
    const actions = element('div', '', { className: 'actions small' })
    actions.append(link('打开成员页', member.link), button('复制成员链接', async () => {
      await navigator.clipboard.writeText(new URL(member.link, location.origin).href)
      message('已复制该衣件的确认链接')
    }))
    info.append(actions)
  }
  if (!project.hasPublishedProof) card.append(garment(member, project.color, project.badge))
  card.append(info)
  return card
}

function paymentPanel(project) {
  const simulation = project.mode === 'simulation'
  const live = project.mode === 'live'
  const panel = element('div', '', { className: 'payment-panel' })
  const status = element('p', project.paymentPending
    ? '上次核销结果待确认。请在本单重新核查。'
    : '待解锁 · 名单预检和预览仍可使用。', { role: 'status' })
  status.setAttribute('aria-live', 'polite')
  const actions = element('div', '', { className: 'actions' })
  const purchase = element('span')
  const check = button(simulation ? '模拟付款并解锁本单' : '查看购买入口或核查权益', async () => {
    status.textContent = simulation ? '正在解锁演示项目…' : '正在核查本单权益…'
    purchase.replaceChildren()
    try {
      const result = await request(projectPath(project, 'unlock'), {})
      if (result.unlocked) {
        renderOrganizer(await request(projectPath(project, 'project')))
        message('本单已解锁，可以逐件复制成员确认链接')
        return
      }
      if (result.purchaseUrl) {
        purchase.append(link(live ? '打开支付宝购买页' : '打开沙箱购买页', result.purchaseUrl))
        check.textContent = '重新核查权益'
        status.textContent = live
          ? '待付款。完成付款后，回到本页点击「重新核查权益」。'
          : '待沙箱模拟购买。完成后，回到本页点击「重新核查权益」。'
        return
      }
      status.textContent = '当前没有可用额度或购买入口。请稍后重新核查。'
    } catch (error) {
      if (!simulation) check.textContent = '重新核查权益'
      status.textContent = '本次解锁结果待确认：' + (error.message || '请稍后重试')
    }
  })
  actions.append(check, purchase)
  panel.append(element('p', '按项目解锁成员专属确认链接与同版供应商文件。'), status, actions)
  return panel
}

function renderOrganizer(project) {
  const header = project.demo && !project.unlocked
    ? hero('试着把 KAI 的 12 改成 7，看看哪两件需要修正。改回 12 后，可模拟解锁并发出确认链接。')
    : hero()
  const team = element('section', '', { className: 'summary' })
  const ready = project.members.filter(member => member.ready).length
  const conflicts = project.members.filter(member => member.issues.length).length
  team.append(element('h2', project.name), element('p', project.id + ' · ' + project.garment + (project.demo ? ' · 虚构演示' : '')),
    element('p', (project.hasPublishedProof ? '已确认 ' : '可交付 ') + ready + ' / ' + project.members.length + ' 件' + (conflicts ? ' · ' + conflicts + ' 件名单需修正' : '')))

  const design = select([['indigo', '靛蓝'], ['gray', '石灰']], project.color)
  const badge = select(Object.entries(badgeLabels),project.badge)
  const applyDesign = button('保存公共设计', async () => {
    renderOrganizer(await request(projectPath(project,'design'), { color: design.value, badge:badge.value, revision: project.revision }))
  })
  applyDesign.disabled = true
  const designImpact = element('span', '', { className: 'muted' })
  function updateDesignImpact() {
    const change = planChange(project,'design',{color:design.value,badge:badge.value})
    applyDesign.disabled = !change.changes.length
    designImpact.textContent = impactText(project,change)
  }
  design.addEventListener('change',updateDesignImpact)
  badge.addEventListener('change',updateDesignImpact)
  const designBar = element('div', '', { className: 'actions' })
  designBar.append(caption('公共配色', design),caption('公共图案',badge), applyDesign, designImpact)
  if (!project.hasPublishedProof) team.append(designBar)
  team.append(button('刷新确认进度', async () => renderOrganizer(await request(projectPath(project,'project')))))
  if (project.lastChange) team.append(element('p','修订 R'+project.lastChange.revision+'：'+formatChanges(project.lastChange.changes)))
  if (project.lastChange) {
    const log = element('ol')
    const history = element('details')
    history.append(element('summary','查看修订记录'), log)
    history.addEventListener('toggle', async () => {
      if (!history.open || log.childElementCount) return
      try {
        const changes = await request(projectPath(project,'history'))
        log.replaceChildren(...changes.map(change => element('li',
          'R'+change.revision+' · '+formatChanges(change.changes)+' · 影响 '+change.affectedIds.length+' 件')))
      } catch (error) { message(error.message) }
    })
    team.append(history)
  }
  const pending = project.members.filter(m=>m.approval==='修改后待复核')
  if (pending.length) team.append(element('p','待重认（'+pending.length+'）：'+pending.map(m=>m.nickname+' #'+m.number).join('、')))

  const list = element('section', '', { className: 'roster', id: 'roster' })
  list.append(...project.members.map((member, index) => memberCard(project, member, index)))

  const checkout = element('section', '', { className: 'checkout' })
  const mode = {
    simulation: '本地模拟 · 不扣款', sandbox: '爱猹收沙箱 · 不扣款', live: '爱猹收 · 支付宝正式付款'
  }[project.mode]
  checkout.append(element('h2', '确认与交付'), element('p', mode + ' · ¥19.90 / 项目（试点价）'))
  if (project.unlocked) {
    const access = element('p', '本单已解锁 · ', { className: 'good' })
    access.append(link('查看衣件并复制成员链接', '#roster', false))
    checkout.append(access)
  } else {
    checkout.append(paymentPanel(project))
  }
  if (project.hasPublishedProof) {
    const reload = async () => renderOrganizer(await request(projectPath(project, 'project')))
    if (project.frozenVersion) {
      checkout.append(element('p', project.frozenVersion + ' 已冻结'))
    } else {
      checkout.append(button('检查当前四视图', async () => {
        message('正在用本机 Edge 检查当前四视图…')
        await request(projectPath(project, 'preflight'), { revision: project.revision })
        await reload()
        message('')
      }))
      const blockers = element('ul')
      for (const reason of project.freezeBlockers) blockers.append(element('li', reason))
      const freeze = button('冻结已确认的四视图', async () => {
        await request(projectPath(project, 'freeze'), { revision: project.revision })
        await reload()
      })
      freeze.disabled = project.freezeBlockers.length > 0
      checkout.append(blockers, freeze)
    }
    const report = project.inspection
    if (report && !report.error) {
      checkout.append(element('p', report.conclusion +
        ' · ' + report.browser), element('p', report.criteria))
    }
    for (const version of project.frozenProofs) {
      const record = element('p')
      record.append(link('查看 ' + version + ' 四视图冻结记录', projectPath(project, 'snapshots/' + version)))
      const downloads = element('div', '', { className: 'actions' })
      for (const [name, label] of Object.entries({
        'proof.pdf':'四视图 PDF', 'proof.svg':'四视图 SVG', 'roster.csv':'确认名单 CSV',
        'instructions.txt':'打样说明 TXT', 'manifest.json':'清单 JSON', 'supplier-check.html':'离线核对页'
      })) downloads.append(link('下载 ' + label, projectPath(project, 'supplier/' + version + '/' + name), false))
      checkout.append(record, downloads)
    }
  }
  if (project.unlocked) {
    if (project.exportVersion) {
      const path = projectPath(project,'export/' + project.exportVersion + '/')
      const exports = element('div', '', { className: 'actions' })
      exports.append(link('查看可打印校对稿', path + 'proof.html'),
        link('下载校对稿 HTML', path + 'proof.html?download=1', false),
        link('下载名单 CSV', path + 'roster.csv', false), link('下载确认清单 JSON', path + 'manifest.json', false),
        link('下载供应商核对页', path + 'supplier-check.html', false))
      checkout.append(element('p', '交付版本 ' + project.exportVersion), exports)
    } else if (!project.hasPublishedProof && ready === project.members.length) {
      checkout.append(button('冻结并生成供应商文件', async () => {
        await request(projectPath(project,'freeze'), { revision: project.revision })
        renderOrganizer(await request(projectPath(project,'project')))
      }))
    } else if (!project.hasPublishedProof) {
      checkout.append(element('p', '名单无错项且所有人确认后，即可冻结并导出同一版本。'))
    }
  }
  const anchor = link('查看本单交付', '#delivery', false)
  anchor.className = 'jump'
  checkout.id = 'delivery'
  const studio = link('打开四视图编辑器与整队预检', '/studio?project=' + encodeURIComponent(project.id))
  studio.className = 'jump'
  header.append(anchor, ' ', studio)
  app.replaceChildren(header, team, list, checkout)
}

function renderMember(result) {
  const { member } = result
  const card = element('section', '', { className: 'member-view' })
  card.append(element('h1', '确认我的团服'), element('p', result.team + ' · ' + result.garment))
  if (result.design) {
    card.append(element('p', '已发布四视图 · 设计版本 ' + result.designVersion))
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
  } else card.append(garment(member, result.color, result.badge))
  card.append(element('h2', member.nickname + ' · ' + member.number + ' · ' + member.size + ' 码'),
    element('p', approvalText(member), { className: member.ready ? 'good' : 'muted' }))
  if (member.issues.length) card.append(element('p', member.issues.join(' · ') + '，请联系队长修改。', { className: 'error' }))
  if (member.differences.length) card.append(element('p','相对上次确认：'+formatChanges(member.differences)))
  if (!member.ready && !member.issues.length) {
    card.append(button('确认这一版', async () => {
      renderMember(await request(memberPath, { preview: member.preview }))
    }))
  }
  card.append(button('刷新预览', async () => renderMember(await request(memberPath))))
  app.replaceChildren(card)
}

try {
  if (memberPath) renderMember(await request(memberPath))
  else renderOrganizer(await request('/api/project'))
} catch (error) {
  const panel = memberPath ? element('h1', '团服确认链接') : hero()
  app.replaceChildren(panel)
  if (!memberPath && error.status === 401) {
    const demo = await request('/api/demo').catch(() => null)
    if (demo?.available) {
      panel.append(
        element('p', '使用虚构的三人名单体验重号检查、模拟解锁和逐件确认。'),
        button('用三人示例试跑', async () => renderOrganizer(await request('/api/demo', {})))
      )
    } else {
      message(error.message)
    }
  } else {
    message(error.message)
  }
}
