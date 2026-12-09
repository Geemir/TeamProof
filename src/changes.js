export const badgeLabels = { none: '无图案', shield: '盾形', disc: '圆形' }
export const fieldLabels = {
  nickname: '昵称',
  number: '号码',
  size: '尺码',
  color: '公共配色',
  badge: '公共图案',
  proof: '四视图设计版本',
}

export function printValues(project, member) {
  return {
    nickname: member.nickname,
    number: member.number,
    size: member.size,
    color: project.color,
    badge: project.badge ?? 'none',
    ...(project.publishedProof && { proof: project.designVersion }),
  }
}

export function differences(before, after) {
  return Object.keys(after)
    .filter((field) => before[field] !== after[field])
    .map((field) => ({ field, before: before[field], after: after[field] }))
}

export function planChange(project, scope, values) {
  const member = scope === 'member' ? project.members.find((m) => m.id === values.id) : null
  if ((scope === 'member' && !member) || !['member', 'design'].includes(scope))
    throw Error('未知变更范围')
  const before = member
    ? { nickname: member.nickname, number: member.number, size: member.size }
    : { color: project.color, badge: project.badge ?? 'none' }
  const after = member
    ? { nickname: values.nickname.trim(), number: values.number.trim(), size: values.size }
    : { color: values.color, badge: values.badge === undefined ? before.badge : values.badge }
  const changes = differences(before, after)
  return {
    changes,
    affectedIds: changes.length ? (member ? [member.id] : project.members.map((m) => m.id)) : [],
  }
}
