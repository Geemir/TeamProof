import { createHash } from 'node:crypto'
import { previewKey, status } from './proof.js'
import { markArt } from '../web/studio-render.js'

export const colors = {
  indigo: { label: '靛蓝', ink: '#353d73' },
  gray: { label: '石灰', ink: '#576573' }
}

export function freezeSnapshot(project, date = new Date()) {
  return {
    id: project.id,
    version: 'R' + String(project.revision).padStart(2, '0'),
    team: project.name,
    garment: project.garment,
    color: colors[project.color].label,
    ink: colors[project.color].ink,
    badge: project.badge ?? 'none',
    frozenAt: date.toISOString(),
    members: project.members.map(member => ({
      id: member.id,
      nickname: member.nickname,
      number: member.number,
      size: member.size,
      quantity: 1,
      confirmation: status(project, member),
      confirmedVersion: previewKey(project, member),
      confirmedAt: member.confirmedAt
    }))
  }
}

function escape(text) {
  return String(text).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character])
}

export function csvCell(value) {
  const text = String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function deliveryFiles(snapshot) {
  const prefix = snapshot.id + '-' + snapshot.version
  const rows = [['项目', '版本', '背印昵称', '背印号码', '尺码', '数量', '确认版本', '确认时间 UTC']]
  for (const member of snapshot.members) {
    rows.push([snapshot.id, snapshot.version, member.nickname, member.number, member.size, member.quantity, member.confirmedVersion, member.confirmedAt])
  }
  const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  const shirts = snapshot.members.map(member => {
    const nickname = escape(member.nickname)
    const length = Math.max(1, [...member.nickname].length)
    const fontSize = Math.min(16, 150 / length)
    const badge = ['shield','disc'].includes(snapshot.badge)
      ? '<g transform="translate(120 50) scale(.18)">' + markArt(snapshot.badge,'white') + '</g>' : ''
    return `<article><svg viewBox="0 0 240 190" role="img" aria-label="${nickname} 的背印预览">
      <path fill="${escape(snapshot.ink)}" d="M87 18 Q120 36 153 18 L194 35 226 67 202 98 174 79 174 170 66 170 66 79 38 98 14 67 46 35Z"/>
      ${badge}<text x="120" y="76" text-anchor="middle" fill="white" font-size="${fontSize}">${nickname}</text>
      <text x="120" y="127" text-anchor="middle" fill="white" font-size="41">${escape(member.number)}</text>
    </svg><strong>${nickname} · ${escape(member.number)}</strong><div>${escape(member.size)} 码 · ${member.quantity} 件 · ${escape(member.confirmation)}</div></article>`
  }).join('')
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escape(prefix)} 团服报价样包</title><style>
@page{size:A4;margin:20mm}*{box-sizing:border-box}body{font:14px/1.6 system-ui,sans-serif;color:#17273b;max-width:830px;margin:30px auto;padding:0 20px}
header{border-bottom:2px solid #17273b;padding-bottom:12px}h1{margin:.1em 0}h2{margin-top:1.3em}.label{color:#805224;font-weight:700}
section{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}article{text-align:center;border:1px solid #dce2eb;padding:6px}svg{width:100%;display:block;font-family:system-ui,sans-serif;font-weight:700}
dt{font-weight:700}dd{margin:0 0 .6em}footer{border-top:1px solid #dce2eb;margin-top:24px;padding-top:10px;font-size:12px;color:#47566c}
@media print{body{margin:0;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}section,dl{break-inside:avoid}}
</style><main><header><div class="label">${snapshot.id==='TP-DEMO-01'?'虚构订单 · 报价演示':'组织试单 · 报价校对'}</div><h1>${escape(snapshot.team)} · 团服报价样包</h1>
<div>${escape(prefix)} ｜ ${escape(snapshot.garment)} ｜ ${escape(snapshot.color)} ｜ 共 ${snapshot.members.length} 件</div></header>
<h2>逐件背印预览</h2><section>${shirts}</section>
<h2>请印制店确认</h2><dl>
<dt>印区与位置</dt><dd>暂按背部居中、印区 240 × 160 mm 询价。请确认各尺码可用印区及领口到背印的具体距离。</dd>
<dt>面料与工艺</dt><dd>请建议适合的面料与印制工艺，并给出 ${snapshot.members.length} 件的总价、单价、最低起订量与打样费用。</dd>
<dt>工期与文件</dt><dd>请提供打样和交付周期，并告知是否还需要矢量原稿、颜色值或字体转曲。</dd></dl>
<footer>冻结时间（UTC） ${escape(snapshot.frozenAt)}。${snapshot.id==='TP-DEMO-01'?'订单、确认与背印示意均为虚构数据，仅供验样和询价演示。':'供本项目验样和询价使用。'}</footer>
</main></html>`
  const documents = {
    'proof.html': { filename: prefix + '-proof.html', type: 'text/html; charset=utf-8', contents: html },
    'roster.csv': { filename: prefix + '-roster.csv', type: 'text/csv; charset=utf-8', contents: csv }
  }
  const manifest = {
    ...snapshot,
    files: Object.values(documents).map(({ filename, contents }) => ({
      filename, sha256: createHash('sha256').update(contents).digest('hex')
    }))
  }
  documents['manifest.json'] = {
    filename: prefix + '-manifest.json',
    type: 'application/json; charset=utf-8',
    contents: JSON.stringify(manifest, null, 2) + '\n'
  }
  return documents
}
