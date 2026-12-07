export const sizes = ['XS', 'S', 'M', 'L', 'XL', '2XL']

export function sampleProject() {
  return {
    id: 'TP-DEMO-01',
    name: '潮汐校园飞盘队',
    garment: '半拉链训练上衣',
    revision: 1,
    designVersion: 1,
    color: 'indigo',
    members: [['lin', 'LIN', '07', 'S'], ['kai', 'KAI', '12', 'M'], ['mio', 'MIO', '21', 'L']].map(
      ([id, nickname, number, size]) => ({ id, nickname, number, size, version: 1, approval: null })
    )
  }
}

export function rosterErrors(members) {
  const errors = new Map()
  const seen = new Map()
  for (const member of members) {
    const issues = []
    errors.set(member.id, issues)
    if (!member.nickname.trim()) issues.push('请填写昵称')
    if (!/^\d{1,2}$/.test(member.number)) {
      issues.push('号码须为一到两位数字')
      continue
    }
    // 印字保留前导零，分配号码时 7 与 07 视为同一号。
    const key = Number(member.number)
    if (!seen.has(key)) seen.set(key, [])
    seen.get(key).push(member)
  }
  for (const group of seen.values()) {
    if (group.length > 1) {
      for (const member of group) errors.get(member.id).push('与队友重号')
    }
  }
  return errors
}

export function reviseMember(member, nickname, number, size = member.size) {
  nickname = nickname.trim()
  number = number.trim()
  if (nickname === member.nickname && number === member.number && size === member.size) return
  Object.assign(member, { nickname, number, size, version: member.version + 1 })
}

export function changeColor(project, color) {
  if (!['indigo', 'gray'].includes(color)) throw new Error('未知配色')
  if (project.color !== color) {
    project.color = color
    project.designVersion++
  }
}

export function previewKey(project, member) {
  return [member.id, project.designVersion, member.version].join('/')
}

export function approve(project, memberId, displayedKey) {
  const member = project.members.find(item => item.id === memberId)
  if (!member || displayedKey !== previewKey(project, member)) throw new Error('预览已更新，请重新核对')
  if (rosterErrors(project.members).get(member.id).length) throw new Error('请先修正该成员的名单问题')
  member.approval = displayedKey
}

export function status(project, member) {
  if (!member.approval) return '待确认'
  return member.approval === previewKey(project, member) ? '已确认' : '修改后待复核'
}
