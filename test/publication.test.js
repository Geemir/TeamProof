import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createTeamProofServer } from '../server.js'
import { provisionOrganization } from '../src/organizations.js'
import { sampleProject } from '../src/proof.js'
import { openStudioDraft, template } from '../src/studio.js'
import { inspectInEdge, installedEdge, withEdgePage } from '../src/edge-preflight.js'
import { renderSupplierArt, supplierTypes } from '../src/supplier-package.js'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const canRunEdge = process.platform === 'win32' || (process.platform === 'darwin' && Boolean(installedEdge()))
async function fixture(t, legacy = false, inspect, renderSupplier) {
  const dir = await mkdtemp(join(tmpdir(), 'teamproof-publication-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'demo.json')
  if (legacy) {
    await writeFile(file, JSON.stringify({
      project: sampleProject(), snapshots: {}, payment: { unlocked: true },
      ownerToken: 'old-owner', ownerId: 'old-id', memberTokens: { lin: 'one', kai: 'two', mio: 'three' }
    }))
  }
  const other = provisionOrganization(file, '模拟 B', 'nickname,number,size\nB,02,M')
  let service, origin, cookie, otherCookie
  async function start() {
    service = createTeamProofServer({ dataFile: file, inspect, renderSupplier })
    service.server.listen(0, '127.0.0.1')
    await once(service.server, 'listening')
    origin = 'http://127.0.0.1:' + service.server.address().port
    const login = async path => (await fetch(origin + path, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]
    cookie = await login(service.organizerPath)
    otherCookie = await login(other.organizerPath)
  }
  const stop = () => new Promise(resolve => service.server.close(resolve))
  await start()
  t.after(stop)
  const req = (path, body, identity = 'owner') => fetch(origin + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(identity ? { cookie: identity === 'owner' ? cookie : otherCookie } : {}) },
    body: body && JSON.stringify(body)
  })
  const project = async () => (await req('/api/project')).json()
  const context = async () => (await req('/api/studio/context')).json()
  const agree = member => req('/api' + member.link, { preview: member.preview }, null)
  const agreeAll = async () => {
    for (const member of (await project()).members) assert.equal((await agree(member)).status, 200)
  }
  const id = (await project()).id
  const publish = (revision, design, bindings, identity) =>
    req('/api/projects/' + id + '/publish-proof', { revision, design, bindings }, identity)
  const disk = async () => JSON.parse(await readFile(file))
  return { req, project, context, agree, agreeAll, publish, disk, restart: async () => { await stop(); await start() } }
}

function drawing() {
  const design = template()
  design.views.right[0].x = 270
  design.views.right[0].angle = 28
  design.views.back[0].id = 'surname'
  design.views.back[1].id = 'digits'
  design.views.back.reverse()
  return { design, bindings: { nickname: 'surname', number: 'digits' } }
}

test('R01 右袖草稿保存后他处升到 R02：恢复原基准、拒绝过期发布，缺基准的旧稿可读', async t => {
  const app = await fixture(t)
  await app.req('/api/unlock', {})
  await app.agreeAll()
  const draft = openStudioDraft(await app.context())
  draft.project.views.right[0].x = 274
  draft.bindings = { nickname: 'name', number: 'number' }
  const saved = JSON.stringify(draft)
  assert.equal((await app.req('/api/edit', {
    revision: 1, id: 'lin', nickname: 'LIN', number: '09', size: 'S'
  })).status, 200)
  const before = await app.disk()
  const context = await app.context()
  assert.equal(context.revision, 2)
  assert.equal(context.published, null)
  const restored = openStudioDraft(context, JSON.parse(saved))
  assert.equal(restored.project.views.right[0].x, 274)
  assert.equal(restored.baseRevision, 1)
  assert.equal((await app.publish(restored.baseRevision, restored.project, restored.bindings)).status, 409)
  assert.deepEqual(await app.disk(), before)

  const legacy = JSON.parse(saved)
  delete legacy.baseRevision
  const unreviewed = openStudioDraft(context, legacy)
  assert.equal(unreviewed.baseRevision, null)
  assert.deepEqual(unreviewed.project, restored.project)
})

for (const legacy of [false, true]) {
  test((legacy ? '旧数据' : '默认三人项目') + '：打开编辑器只读，发布后禁止新包，历史三件跨重启逐字节一致', async t => {
    const app = await fixture(t, legacy)
    const before = await app.disk()
    assert.equal((await app.req('/studio')).status, 200)
    assert.equal((await app.context()).published, null)
    assert.deepEqual(await app.disk(), before)
    if (!legacy) await app.req('/api/unlock', {})
    await app.agreeAll()
    assert.equal((await app.req('/api/freeze', { revision: 1 })).status, 200)
    const files = ['proof.html', 'roster.csv', 'manifest.json']
    const download = async name => {
      const r = await app.req('/api/export/R01/' + name)
      assert.equal(r.status, 200)
      return Buffer.from(await r.arrayBuffer())
    }
    const old = await Promise.all(files.map(download))
    const { design, bindings } = drawing()
    assert.equal((await app.publish(1, design, bindings)).status, 200)
    await app.agreeAll()
    assert.equal((await app.req('/api/freeze', { revision: 2 })).status, 409)
    assert.deepEqual(Object.keys((await app.disk()).snapshots), ['R01'])
    for (const name of files) assert.equal((await app.req('/api/export/R02/' + name)).status, 404)
    await app.restart()
    assert.deepEqual((await app.context()).published, { design, bindings })
    assert.deepEqual(await Promise.all(files.map(download)), old)
  })
}

test('发布以项目和修订为准；失败和重复发布保留版本、确认和时间', async t => {
  const app = await fixture(t)
  await app.req('/api/unlock', {})
  await app.agreeAll()
  const { design, bindings } = drawing()
  const before = await app.disk()
  const otherBefore = await (await app.req('/api/studio/context', undefined, 'other')).json()
  assert.equal((await app.publish(1, design, bindings, null)).status, 401)
  assert.equal((await app.publish(1, design, bindings, 'other')).status, 403)
  assert.deepEqual(await app.disk(), before)
  assert.deepEqual(await (await app.req('/api/studio/context', undefined, 'other')).json(), otherBefore)
  const alt = structuredClone(design)
  alt.views.right[0].angle++
  const writes = await Promise.all([app.publish(1, design, bindings), app.publish(1, alt, bindings)])
  assert.deepEqual(writes.map(r => r.status).sort(), [200, 409])
  const winner = writes[0].ok ? design : alt
  assert.deepEqual((await app.context()).published.design, winner)
  assert.deepEqual((await app.project()).members.map(m => m.approval), Array(3).fill('修改后待复核'))
  await app.agreeAll()
  const saved = await app.disk()
  const invalid = structuredClone(winner)
  invalid.views.back.push({ ...invalid.views.left[0], id: 'back-mark' })
  for (const bad of [undefined, { nickname: 'surname', number: 'surname' }, { nickname: 'back-mark', number: 'digits' }]) {
    assert.equal((await app.publish(2, invalid, bad)).status, 400)
    assert.deepEqual(await app.disk(), saved)
  }
  assert.equal((await app.publish(2, winner, bindings)).status, 200)
  assert.deepEqual(await app.disk(), saved)
  assert.equal((await app.req('/api/design', { revision: 2, color: 'gray' })).status, 409)
  assert.deepEqual(await app.disk(), saved)
})

test('非默认绑定使用本人服务端印字；公共稿、绑定与个人改号使相应旧键失效', async t => {
  const app = await fixture(t)
  await app.req('/api/unlock', {})
  const { design, bindings } = drawing()
  design.localRoster = ['本地假名单']
  design.localApprovals = ['本地假确认']
  let members = (await app.project()).members
  assert.equal((await app.publish(1, design, bindings)).status, 200)
  assert.equal((await app.agree(members[0])).status, 409)
  for (const member of members) {
    const page = await (await app.req('/api' + member.link, undefined, null)).json()
    assert.equal(page.designVersion, 2)
    assert.deepEqual(page.design.views.right, design.views.right)
    assert.deepEqual(page.design.views.back.map(l => [l.id, l.text]), [['digits', member.number], ['surname', member.nickname]])
    assert.equal(page.member.ready, false)
    assert.equal(page.members, undefined)
    for (const other of members.filter(m => m.id !== member.id)) {
      assert.ok(!JSON.stringify(page).includes(other.nickname))
      assert.ok(!JSON.stringify(page).includes(other.link))
    }
    assert.ok(!JSON.stringify(page).includes('本地假'))
  }
  for (const revision of [2, 3]) {
    await app.agreeAll()
    members = (await app.project()).members
    if (revision === 2) design.views.right[0].x++
    else Object.assign(bindings, { nickname: 'digits', number: 'surname' })
    assert.equal((await app.publish(revision, design, bindings)).status, 200)
    const p = await app.project()
    assert.equal(p.revision, revision + 1)
    assert.equal(p.designVersion, revision + 1)
    assert.ok(p.members.every(m => m.approval === '修改后待复核'))
    assert.equal((await app.agree(members[0])).status, 409)
  }
  await app.agreeAll()
  members = (await app.project()).members
  assert.equal((await app.req('/api/edit', { revision: 4, id: 'lin', nickname: 'LIN', number: '09', size: 'S' })).status, 200)
  await app.restart()
  const p = await app.project()
  assert.deepEqual(p.members.map(m => m.ready), [false, true, true])
  assert.equal(p.members[1].preview, members[1].preview)
  assert.equal((await app.agree(members[0])).status, 409)
  assert.equal((await app.agree(p.members[0])).status, 200)
})

const proofPath = '/api/projects/TP-DEMO-01'
const bindings = { nickname: 'name', number: 'number' }
const runCheck = async (app, revision) => {
  const response = await app.req(proofPath + '/preflight', { revision })
  assert.equal(response.status, 200)
  return response.json()
}
const freeze = (app, revision) => app.req(proofPath + '/freeze', { revision })

test('冻结门槛一次列全、拒绝客户端报告、晚到的预检不可放行新修订', async t => {
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const app = await fixture(t, false, async () => { started.resolve(); return finish.promise })
  const design = template()
  await app.publish(1, design, bindings)
  for (const extra of [{ passed: true }, { issues: [] }, { inspection: { organizationId: 'B', issues: [] } }]) {
    assert.equal((await app.req(proofPath + '/preflight', { revision: 2, ...extra })).status, 400)
    assert.equal((await app.req(proofPath + '/freeze', { revision: 2, ...extra })).status, 409)
  }
  assert.equal((await app.req(proofPath + '/preflight', { revision: 2 }, 'other')).status, 403)
  const denied = await freeze(app, 2)
  assert.equal(denied.status, 409)
  assert.deepEqual((await denied.json()).blockers, [
    '项目尚未解锁', '缺少当前修订的预检', '待确认：LIN #07', '待确认：KAI #12', '待确认：MIO #21'
  ])
  const pending = app.req(proofPath + '/preflight', { revision: 2 })
  await started.promise
  design.views.right[0].x++
  assert.equal((await app.publish(2, design, bindings)).status, 200)
  finish.resolve({ issues: [], areas: {}, browser: 'test' })
  assert.equal((await pending).status, 409)
  assert.equal((await app.project()).inspection, null)
  assert.deepEqual((await app.disk()).snapshots, {})
})

test('执行器缺失和超时均显示预检未完成，不能冻结', async t => {
  const errors = ['找不到桌面版 Edge', 'Edge 检查超时']
  let index = 0
  const app = await fixture(t, false, async (project, origin) => {
    if (index++ === 0) return inspectInEdge(project, origin, { executable: join(tmpdir(), 'teamproof-missing-edge.exe') })
    if (canRunEdge) return inspectInEdge(project, origin, { timeout: 5 })
    throw Error(errors[1])
  })
  await app.publish(1, template(), bindings)
  for (const expected of errors) {
    assert.equal((await runCheck(app, 2)).error, expected)
    assert.ok((await app.project()).freezeBlockers.includes('预检未完成：' + expected))
    assert.equal((await freeze(app, 2)).status, 409)
    assert.deepEqual((await app.disk()).snapshots, {})
  }
})

test('Edge 固定印区：右袖墨迹、逐人背印、叠印和解码失败', { skip: !canRunEdge }, async t => {
  const app = await fixture(t)
  const design = template()
  design.views.right = [{ ...design.views.left[0], id: 'right-disc', mark: 'disc', x: 355, size: 40 }]
  await app.publish(1, design, bindings)
  const initial = await runCheck(app, 2)
  assert.ifError(initial.error ? Error(initial.error) : null)
  assert.match(initial.browser, /^Edge \d+\.\d+\.\d+\.\d+$/)
  assert.ok(initial.issues.some(i => i.view === 'right' && i.id === 'right-disc' && i.rule === 'bounds'))
  design.views.right[0].x = 300
  design.views.left.push({ ...design.views.left[0], id: 'overprint' })
  await app.publish(2, design, bindings)
  await app.req('/api/edit', { revision: 3, id: 'lin', nickname: 'W'.repeat(20), number: '07', size: 'S' })
  const corrected = await runCheck(app, 4)
  assert.ok(!corrected.issues.some(i => i.view === 'right'))
  assert.ok(corrected.issues.some(i => i.view === 'back' && i.id === 'name' && i.member === 'lin' && i.rule === 'bounds'))
  assert.ok(corrected.issues.some(i => i.view === 'left' && i.above === 'overprint' && i.rule === 'overlap'))
  assert.ok(!(await app.project()).freezeBlockers.some(s => s.includes('KAI · 背面')))
  design.views.right.push({ ...design.views.right[0], id: 'bad-image', kind: 'image', src: 'data:image/png;base64,AAAA', ratio: 1 })
  await app.publish(4, design, bindings)
  assert.match((await runCheck(app, 5)).error, /图层图片解码失败：bad-image/)
  assert.equal((await freeze(app, 5)).status, 409)
  assert.deepEqual((await app.disk()).snapshots, {})
})

test('Edge 通过后原子冻结；改稿、重启保留快照和历史三件，不改变模拟权益', { skip: !canRunEdge }, async t => {
  const app = await fixture(t)
  await app.req('/api/unlock', {})
  const payment = (await app.disk()).payment
  await app.agreeAll()
  assert.equal((await freeze(app, 1)).status, 200)
  const files = ['proof.html', 'roster.csv', 'manifest.json']
  const download = async name => {
    const response = await app.req(proofPath + '/export/R01/' + name)
    assert.equal(response.status, 200)
    return Buffer.from(await response.arrayBuffer())
  }
  const originals = await Promise.all(files.map(download))
  const design = template()
  await app.publish(1, design, bindings)
  await app.agreeAll()
  const report = await runCheck(app, 2)
  assert.deepEqual(report.issues, [], report.error)
  const frozen = await freeze(app, 2)
  assert.equal(frozen.status, 200)
  const snapshot = await frozen.json()
  assert.deepEqual(snapshot.design, design)
  assert.deepEqual(snapshot.bindings, bindings)
  assert.deepEqual(snapshot.inspection, report)
  assert.ok(snapshot.frozenAt && snapshot.members.every(m => m.confirmedVersion && m.confirmedAt))
  assert.deepEqual(await (await freeze(app, 2)).json(), snapshot)
  assert.equal((await app.project()).exportVersion, null)
  assert.deepEqual(await runCheck(app, 2), report)
  assert.equal((await app.req(proofPath + '/snapshots/R02', undefined, 'other')).status, 403)
  for (const name of files) assert.equal((await app.req(proofPath + '/export/R02/' + name)).status, 404)

  await app.req('/api/edit', { revision: 2, id: 'lin', nickname: 'LINA', number: '07', size: 'S' })
  let current = await app.project()
  assert.equal(current.inspection, null)
  assert.deepEqual(current.members.map(m => m.ready), [false, true, true])
  assert.equal((await freeze(app, 2)).status, 409)
  await app.agree(current.members[0])
  assert.deepEqual((await runCheck(app, 3)).issues, [])
  design.views.right[0].x++
  await app.publish(3, design, bindings)
  assert.equal((await freeze(app, 3)).status, 409)
  current = await app.project()
  assert.ok(current.members.every(m => !m.ready))
  assert.equal(current.inspection, null)
  assert.deepEqual(Object.keys((await app.disk()).snapshots), ['R01', 'R02'])
  await app.restart()
  const original = await (await app.req(proofPath + '/snapshots/R02')).json()
  assert.deepEqual(original, snapshot)
  assert.deepEqual(original.members.map(m => m.nickname), ['LIN', 'KAI', 'MIO'])
  assert.deepEqual(await Promise.all(files.map(download)), originals)
  assert.deepEqual((await app.disk()).payment, payment)
})

test('历史冻结样包：并发 PDF 失败整包不可读，跨重启重试发布，同版停用生成器后逐字节重下', { skip: !canRunEdge }, async t => {
  let phase = 'pdf-failure', calls = 0
  const app = await fixture(t, false, undefined, async (snapshot, origin) => {
    calls++
    if (phase === 'disabled') throw Error('生成器已停用')
    if (phase === 'pdf-failure') return renderSupplierArt(snapshot, origin, () => { throw Error('模拟打印 PDF 失败') })
    return renderSupplierArt(snapshot, origin)
  })
  const design = template()
  await app.req('/api/unlock', {})
  await app.publish(1, design, bindings)
  await app.agreeAll()
  assert.deepEqual((await runCheck(app, 2)).issues, [])
  const snapshot = await (await freeze(app, 2)).json()
  const payment = (await app.disk()).payment
  await app.req('/api/edit', { revision: 2, id: 'lin', nickname: 'LATER', number: '07', size: 'S' })
  const base = proofPath + '/supplier/R02/'
  const names = Object.keys(supplierTypes)
  const reads = () => Promise.all(names.map(name => app.req(base + name)))
  const failed = await reads()
  assert.ok(failed.every(r => r.status === 500))
  assert.equal(calls, 1)
  assert.deepEqual((await app.disk()).snapshots.R02, snapshot)

  await app.restart()
  phase = 'retry'
  const bytes = async () => Promise.all((await reads()).map(async (r, i) => {
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('content-disposition'), 'attachment; filename="TP-DEMO-01-R02-' + names[i] + '"')
    return Buffer.from(await r.arrayBuffer())
  }))
  const originals = await bytes()
  assert.equal(calls, 2)
  const manifest = JSON.parse(originals.at(-1))
  assert.deepEqual(Object.keys(manifest).sort(), ['files','format','id','version'])
  assert.deepEqual(manifest.files, names.slice(0,4).map((name,i) => ({
    filename: 'TP-DEMO-01-R02-' + name, sha256: createHash('sha256').update(originals[i]).digest('hex')
  })))
  const csv = originals[2].toString('utf8')
  for (const m of snapshot.members) {
    const [designRevision, memberRevision] = m.confirmedVersion.split('/').slice(-2)
    assert.ok(csv.includes([m.nickname,m.number,m.size,m.quantity,designRevision,memberRevision,m.confirmedAt]
      .map(v => '"' + v + '"').join(',')))
  }
  assert.doesNotMatch(csv, /LATER|lin\/|kai\/|mio\//)
  phase = 'disabled'
  await app.req('/api/edit', { revision: 3, id: 'lin', nickname: 'NEXT', number: '07', size: 'S' })
  await app.restart()
  assert.deepEqual(await bytes(), originals)
  assert.equal(calls, 2)
  assert.equal((await app.req(base + 'manifest.json', undefined, 'other')).status, 403)
  assert.deepEqual((await app.disk()).snapshots.R02, snapshot)
  assert.deepEqual((await app.disk()).payment, payment)
})

test('逐件报价提示在下载的三页 PDF 和三组 SVG 上完整可见', { skip: !canRunEdge }, async t => {
  try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }) }
  catch (error) { if (error.code === 'ENOENT') return t.skip('逐页 PDF 栅格回归需要 pdftoppm'); throw error }
  const app = await fixture(t)
  await app.req('/api/unlock', {})
  await app.publish(1, template(), bindings)
  await app.agreeAll()
  assert.deepEqual((await runCheck(app, 2)).issues, [])
  assert.equal((await freeze(app, 2)).status, 200)
  const base = proofPath + '/supplier/R02/'
  const pdf = await app.req(base + 'proof.pdf'), svg = await app.req(base + 'proof.svg')
  assert.equal(pdf.status, 200)
  assert.equal(svg.status, 200)
  const notice = '报价／打样校对用，量产前须由印制店确认'
  const width = 440, height = 35
  // Read the exported visible glyphs and independently draw the expected line
  // into the same header crop (canvas origin 32,60). This also detects alt-only text.
  async function sampleHeader(source, notice, width, height) {
    const c = document.createElement('canvas')
    c.width = width; c.height = height
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const clear = () => { ctx.fillStyle = 'white'; ctx.fillRect(0, 0, width, height) }
    const pixels = () => [...ctx.getImageData(0, 0, width, height).data].filter((_,i) => i % 4 === 0)
    clear()
    ctx.fillStyle = '#17273b'
    ctx.font = '19px "Microsoft YaHei", sans-serif'
    ctx.fillText(notice, 16, 24)
    const reference = pixels(), groups = []
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
    for (const sheet of doc.documentElement.children) {
      const labels = [...sheet.querySelectorAll('[aria-label]')].filter(e => e.getAttribute('aria-label') === notice)
      if (labels.length !== 1) throw Error('每件需要一个完整提示')
      const glyph = labels[0].querySelector('image'), image = new Image()
      image.src = glyph.getAttribute('href')
      await image.decode()
      clear()
      ctx.drawImage(image, +glyph.getAttribute('x') - 32, +glyph.getAttribute('y') - 60,
        +glyph.getAttribute('width'), +glyph.getAttribute('height'))
      groups.push(pixels())
    }
    return { reference, groups }
  }
  const args = [await svg.text(), notice, width, height].map(x => JSON.stringify(x)).join(',')
  const { reference, groups } = await withEdgePage(new URL(svg.url).origin, async command => {
    const r = await command('Runtime.evaluate', { expression: '(' + sampleHeader.toString() + ')(' + args + ')',
      awaitPromise: true, returnByValue: true })
    assert.ok(!r.exceptionDetails, r.exceptionDetails?.exception?.description)
    return r.result.value
  })
  assert.equal(groups.length, 3)
  const dir = await mkdtemp(join(tmpdir(), 'teamproof-printed-notice-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, 'proof.pdf'), Buffer.from(await pdf.arrayBuffer()))
  execFileSync('pdftoppm', ['-gray', '-r','127','-x','32','-y','60','-W',String(width),'-H',String(height),
    join(dir,'proof.pdf'), join(dir,'page')])
  function checkInk(actual, label) {
    // PDF and SVG antialias differently. Per-character ink coverage catches
    // missing glyphs, and the total pixel difference catches displaced lines.
    let difference = 0
    for (let x = 16; x < 16 + notice.length * 19; x += 19) {
      let ink = 0, expected = 0
      for (let y = 0; y < height; y++) for (let dx = x; dx < x+19; dx++) {
        const i = y * width + dx
        ink += 255 - actual[i]; expected += 255 - reference[i]
        difference += Math.abs(actual[i] - reference[i])
      }
      if (expected > 1500) assert.ok(ink > expected * 0.55 && ink < expected * 1.6, label + ' 字形列 ' + x)
    }
    assert.ok(difference / actual.length < 23, label + ' 提示行像素差')
  }
  for (const [i, group] of groups.entries()) {
    checkInk(group, 'SVG ' + (i+1))
    const pgm = await readFile(join(dir, 'page-' + (i+1) + '.pgm'))
    const header = Buffer.from('P5\n' + width + ' ' + height + '\n255\n')
    assert.ok(pgm.subarray(0, header.length).equals(header))
    checkInk(pgm.subarray(header.length), 'PDF ' + (i+1))
  }
})
