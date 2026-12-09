import { previewKey } from './proof.js'

export const rules = 'four-view-canvas-v1'
export const versionOf = revision => 'R' + String(revision).padStart(2, '0')

export function currentInspection({ project, organization, inspection }) {
  return inspection?.projectId === project.id && inspection.organizationId === organization.id &&
    inspection.revision === project.revision && inspection.rules === rules ? inspection : null
}

export function freezeBlockers(state) {
  const { project, payment } = state
  const blockers = []
  if (!payment.unlocked) blockers.push('项目尚未解锁')
  const report = currentInspection(state)
  if (!report) blockers.push('缺少当前修订的预检')
  else if (report.error) blockers.push('预检未完成：' + report.error)
  else {
    const sides = { front: '正面', back: '背面', left: '左袖', right: '右袖' }
    for (const issue of report.issues) {
      const member = project.members.find(m => m.id === issue.member)
      const label = { bounds: '墨迹越界', overlap: '墨迹叠印' }[issue.rule] ?? issue.expected
      blockers.push([member?.nickname, sides[issue.view], issue.id, label, issue.actual].filter(Boolean).join(' · '))
    }
  }
  for (const member of project.members) {
    if (member.approval !== previewKey(project, member) || !member.confirmedAt) {
      blockers.push('待确认：' + member.nickname + ' #' + member.number)
    }
  }
  return blockers
}

export function freezeFourViews(state) {
  const { project } = state
  const version = versionOf(project.revision)
  if (state.snapshots[version]?.kind === 'four-view') return state.snapshots[version]
  const blockers = freezeBlockers(state)
  if (blockers.length) throw Object.assign(Error(blockers.join('；')), { statusCode: 409, blockers })
  const snapshot = {
    kind: 'four-view', version, frozenAt: new Date().toISOString(), organizationId: state.organization.id,
    projectId: project.id, team: project.name, garment: project.garment, revision: project.revision,
    designVersion: project.designVersion, ...project.publishedProof, inspection: currentInspection(state),
    members: project.members.map(({ id, nickname, number, size, approval, confirmedAt }) =>
      ({ id, nickname, number, size, quantity: 1, confirmedVersion: approval, confirmedAt }))
  }
  state.snapshots[version] = snapshot
  return snapshot
}
