const app = document.querySelector('#app')
const notice = document.querySelector('#notice')
const memberPath = location.pathname.startsWith('/member/') ? '/api' + location.pathname : null
const sizes = ['XS', 'S', 'M', 'L', 'XL', '2XL']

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
  if (!response.ok) throw new Error(result.error || '请稍后重试')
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

function garment(member, color) {
  const panel = element('div', '', { className: 'garment ' + color })
  const print = element('div', '', { className: 'shirt' })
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

  const form = element('form')
  const nickname = element('input', '', { value: member.nickname, maxLength: 40, autocomplete: 'off' })
  const number = element('input', '', { value: member.number, maxLength: 2, inputMode: 'numeric' })
  const size = select(sizes.map(value => [value, value]), member.size)
  const fields = element('div', '', { className: 'fields' })
  fields.append(caption('背印昵称', nickname), caption('号码', number), caption('尺码', size))
  const impact = element('p', '', { className: 'muted' })
  const save = element('button', '保存衣件', { type: 'submit', disabled: true })
  const updateImpact = () => {
    const dirty = nickname.value.trim() !== member.nickname || number.value.trim() !== member.number || size.value !== member.size
    impact.textContent = dirty ? (member.approval === '已确认' ? '保存后仅这件衣服需要重新确认' : '此次改动只影响这件衣服') : ''
    save.disabled = !dirty
  }
  form.addEventListener('input', updateImpact)
  form.addEventListener('submit', event => perform(save, async () => {
    renderOrganizer(await request('/api/edit', {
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
  card.append(garment(member, project.color), info)
  return card
}

function renderOrganizer(project) {
  const header = hero()
  const team = element('section', '', { className: 'summary' })
  const ready = project.members.filter(member => member.ready).length
  const conflicts = project.members.filter(member => member.issues.length).length
  team.append(element('h2', project.name), element('p', project.id + ' · ' + project.garment + ' · 虚构演示'),
    element('p', '可交付 ' + ready + ' / ' + project.members.length + ' 件' + (conflicts ? ' · ' + conflicts + ' 件名单需修正' : '')))

  const design = select([['indigo', '靛蓝'], ['gray', '石灰']], project.color)
  const applyDesign = button('应用配色', async () => {
    renderOrganizer(await request('/api/design', { color: design.value, revision: project.revision }))
  })
  applyDesign.disabled = true
  const designImpact = element('span', '', { className: 'muted' })
  design.addEventListener('change', () => {
    applyDesign.disabled = design.value === project.color
    designImpact.textContent = applyDesign.disabled ? '' : '保存后全队 ' + project.members.length + ' 件均需确认新版'
  })
  const designBar = element('div', '', { className: 'actions' })
  designBar.append(caption('公共配色', design), applyDesign, designImpact)
  team.append(designBar, button('刷新确认进度', async () => renderOrganizer(await request('/api/project'))))

  const list = element('section', '', { className: 'roster' })
  list.append(...project.members.map((member, index) => memberCard(project, member, index)))

  const checkout = element('section', '', { className: 'checkout' })
  const mode = project.mode === 'simulation' ? '本地模拟 · 不扣款' : '爱猹收沙箱 · 不扣款'
  checkout.append(element('h2', '确认与交付'), element('p', mode + ' · ¥19.90 / 项目（试点价）'))
  if (!project.unlocked) {
    const purchase = element('p')
    checkout.append(button(project.mode === 'simulation' ? '模拟付款并解锁本单' : '获取购买入口 / 核查权益', async () => {
      const result = await request('/api/unlock', {})
      if (result.unlocked) {
        renderOrganizer(await request('/api/project'))
        message('本单已解锁，可以发出成员确认链接')
      } else if (result.purchaseUrl) {
        purchase.replaceChildren(link('打开沙箱购买页', result.purchaseUrl))
        message('完成沙箱购买后，回到这里重新核查权益')
      } else {
        purchase.replaceChildren()
        message('当前没有可用额度或购买入口，请稍后重试')
      }
    }), purchase)
  } else {
    checkout.append(element('p', '本单已解锁'))
    if (project.exportVersion) {
      const path = '/api/export/' + project.exportVersion + '/'
      const exports = element('div', '', { className: 'actions' })
      exports.append(link('查看可打印校对稿', path + 'proof.html'),
        link('下载校对稿 HTML', path + 'proof.html?download=1', false),
        link('下载名单 CSV', path + 'roster.csv', false), link('下载确认清单 JSON', path + 'manifest.json', false))
      checkout.append(element('p', '交付版本 ' + project.exportVersion), exports)
    } else if (ready === project.members.length) {
      checkout.append(button('冻结并生成供应商文件', async () => {
        await request('/api/freeze', { revision: project.revision })
        renderOrganizer(await request('/api/project'))
      }))
    } else {
      checkout.append(element('p', '名单无错项且所有人确认后，即可冻结并导出同一版本。'))
    }
  }
  const anchor = link('查看本单交付', '#delivery', false)
  anchor.className = 'jump'
  checkout.id = 'delivery'
  const studio = link('打开四视图编辑器与整队预检', '/studio')
  studio.className = 'jump'
  header.append(anchor, ' ', studio)
  app.replaceChildren(header, team, list, checkout)
}

function renderMember(result) {
  const { member } = result
  const card = element('section', '', { className: 'member-view' })
  card.append(element('h1', '确认我的团服'), element('p', result.team + ' · ' + result.garment),
    garment(member, result.color), element('h2', member.nickname + ' · ' + member.number + ' · ' + member.size + ' 码'),
    element('p', approvalText(member), { className: member.ready ? 'good' : 'muted' }))
  if (member.issues.length) card.append(element('p', member.issues.join(' · ') + '，请联系队长修改。', { className: 'error' }))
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
  app.replaceChildren(memberPath ? element('h1', '团服确认链接') : hero())
  message(error.message)
}
