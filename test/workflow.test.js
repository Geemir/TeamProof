import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createTeamProofServer } from '../server.js'
import { parsePublicOrigin } from '../src/deployment.js'
import { provisionOrganization } from '../src/organizations.js'
import { openProjectStore } from '../src/store.js'
import { createSandboxPayment, paymentSettings, sandboxUnlock } from '../src/payment.js'

test('模拟、沙箱和正式服务使用各自的订单文件，缺项或混用时拒绝启动', () => {
  assert.deepEqual(paymentSettings({}), { mode: 'simulation', filename: 'simulation.json', credentials: null })
  for (const mode of ['sandbox', 'live']) {
    const prefix = 'TEAMPROOF_WATCHA_' + mode.toUpperCase()
    const pair = { [prefix + '_KEY']: 'mock-key', [prefix + '_ENTITLEMENT_ID']: 'ent_mock' }
    assert.deepEqual(paymentSettings(pair), {
      mode, filename: mode + '.json', credentials: { key: 'mock-key', entitlementId: 'ent_mock' }
    })
    assert.throws(() => paymentSettings({ [prefix + '_KEY']: 'mock-key' }), /同时配置/)
  }
  assert.throws(() => paymentSettings({
    TEAMPROOF_WATCHA_SANDBOX_KEY: 'sandbox-mock',
    TEAMPROOF_WATCHA_LIVE_ENTITLEMENT_ID: 'ent_live'
  }), /不同服务实例/)
})

async function start(dataFile, payment, publicOrigin, demoEnabled) {
  const { handleRequest, organizerPath } = createTeamProofServer({ dataFile, payment, publicOrigin, demoEnabled })
  const localOrigin = 'http://127.0.0.1:3000'
  const origin = publicOrigin ?? localOrigin
  async function send(path, { method, headers, body }) {
    const request = Readable.from(body ? [Buffer.from(body)] : [])
    Object.assign(request, { url: path, method, headers: { host: new URL(origin).host, ...headers } })
    const responseHeaders = new Headers()
    let code = 200
    let output
    const response = {
      headersSent: false,
      setHeader(name, value) { responseHeaders.set(name, value) },
      writeHead(statusCode, values = {}) {
        code = statusCode
        for (const [name, value] of Object.entries(values)) responseHeaders.set(name, value)
        this.headersSent = true
        return this
      },
      end(contents) { output = contents }
    }
    await handleRequest(request, response, localOrigin)
    return new Response(output, { status: code, headers: responseHeaders })
  }
  async function signIn(path = organizerPath) {
    const signedIn = await send(path, { method: 'GET' })
    const cookie = signedIn.headers.get('set-cookie').split(';')[0]
    return (path, body, owner = true) => send(path, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(owner ? { cookie } : {}),
        ...(body ? { 'content-type': 'application/json', origin } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    })
  }
  return { request: await signIn(), signIn, send, organizerPath }
}

test('HTTPS 反代使用指定域名、HTTPS 会话和同源改稿，成员链接沿用公网入口', async t => {
  assert.equal(parsePublicOrigin('https://review.example/'), 'https://review.example')
  for (const invalid of ['http://review.example', 'https://review.example/demo',
    'https://review.example/?a=1', 'https://person@review.example', 'https://review.example/#test']) {
    assert.throws(() => parsePublicOrigin(invalid), /HTTPS/)
  }
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-deployment-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const app = await start(join(directory, 'simulation.json'), null, 'https://review.example')

  const session = await app.send(app.organizerPath, { method: 'GET' })
  assert.equal(session.status, 303)
  assert.match(session.headers.get('set-cookie'), /; HttpOnly; SameSite=Strict; Secure$/)
  const wrongHost = await app.send(app.organizerPath, {
    method: 'GET', headers: { host: 'other.example', 'x-forwarded-host': 'review.example' }
  })
  assert.equal(wrongHost.status, 403)
  const cookie = session.headers.get('set-cookie').split(';')[0]
  const crossOrigin = await app.send('/api/unlock', {
    method: 'POST', body: '{}',
    headers: { cookie, 'content-type': 'application/json', origin: 'https://other.example' }
  })
  assert.equal(crossOrigin.status, 403)
  assert.equal((await (await app.request('/api/project')).json()).unlocked, false)

  assert.equal((await app.request('/api/unlock', {})).status, 200)
  const { members } = await (await app.request('/api/project')).json()
  const memberPage = await app.request(members[0].link, undefined, false)
  assert.equal(memberPage.status, 200)
  const proof = await app.request('/api' + members[0].link, undefined, false)
  assert.equal((await proof.json()).member.nickname, 'LIN')
})

test('网页三人试单按会话隔离，刷新复用项目，未开放时拒绝创建', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-review-demo-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'review-demo.json')
  const origin = 'https://review.example'
  const app = await start(file, null, origin, true)
  const begin = (cookie, browserOrigin = origin, send = app.send) => send('/api/demo', {
    method: 'POST', body: '{}',
    headers: { origin: browserOrigin, 'content-type': 'application/json', ...(cookie && { cookie }) }
  })
  assert.equal((await begin(null, 'https://other.example')).status, 403)
  assert.deepEqual(await (await app.send('/api/demo', { method: 'GET' })).json(), { available: true })

  const first = await begin()
  const second = await begin()
  const teamA = await first.json()
  const teamB = await second.json()
  assert.equal(teamA.demo, true)
  assert.deepEqual(teamA.members.map(m => m.number), ['07', '12', '21'])
  assert.notEqual(teamA.id, teamB.id)
  const cookieA = first.headers.get('set-cookie').split(';')[0]
  assert.equal((await (await begin(cookieA)).json()).id, teamA.id)
  const otherProject = await app.send('/api/projects/' + teamB.id + '/project', {
    method: 'GET', headers: { cookie: cookieA }
  })
  assert.equal(otherProject.status, 403)

  const restarted = await start(file, null, origin, true)
  assert.equal((await (await begin(cookieA, origin, restarted.send)).json()).id, teamA.id)
  for (let i = 2; i < 40; i++) assert.equal((await begin(null, origin, restarted.send)).status, 200)
  assert.equal((await begin(null, origin, restarted.send)).status, 503)
  assert.equal((await begin(cookieA, origin, restarted.send)).status, 200)
  const disabled = await start(join(directory, 'simulation.json'), null, origin)
  assert.equal((await begin(null, origin, disabled.send)).status, 404)
  assert.throws(() => createTeamProofServer({ dataFile: file, payment: {}, demoEnabled: true }), /模拟环境/)
})

test('本地订单在重启后恢复，成员隔离，旧版拒绝，导出保持冻结版本', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-test-'))
  const dataFile = join(directory, 'project.json')
  let app = await start(dataFile)
  const getProject = async () => (await app.request('/api/project')).json()
  const getMember = async link => (await app.request('/api' + link, undefined, false)).json()
  const confirm = (link, preview) => app.request('/api' + link, { preview }, false)

  try {
    const initial = await getProject()
    assert.equal(initial.mode, 'simulation')
    assert.equal(initial.unlocked, false)
    assert.equal(initial.members[0].link, null)
    assert.equal((await app.request('/api/project', undefined, false)).status, 401)
    assert.equal((await app.request('/api/freeze', { revision: 1 })).status, 409)
    assert.equal((await app.request('/api/unlock', {}, false)).status, 401)

    const unlock = await Promise.all([app.request('/api/unlock', {}), app.request('/api/unlock', {})])
    for (const response of unlock) assert.deepEqual(await response.json(), { unlocked: true })
    const { members } = await getProject()
    app = await start(dataFile)
    assert.equal((await getProject()).unlocked, true)
    assert.deepEqual((await getProject()).members.map(member => member.link), members.map(member => member.link))

    const lin = await getMember(members[0].link)
    assert.equal(lin.member.nickname, 'LIN')
    assert.equal(lin.members, undefined)
    assert.equal(JSON.stringify(lin).includes('KAI'), false)
    assert.equal((await confirm(members[0].link, members[1].preview)).status, 409)

    for (const member of members) assert.equal((await confirm(member.link, member.preview)).status, 200)
    const initialFreeze = await app.request('/api/freeze', { revision: 1 })
    assert.deepEqual(await initialFreeze.json(), { version: 'R01' })
    const old = await (await app.request('/api/export/R01/roster.csv')).text()
    assert.match(old, /"LIN","07","S"/)
    assert.equal((await app.request('/api/export/R01/roster.csv', undefined, false)).status, 401)

    const conflict = await app.request('/api/edit', { revision: 1, id: 'kai', nickname: 'KAI', number: '7', size: 'M' })
    const conflicted = await conflict.json()
    assert.deepEqual(conflicted.members.map(member => member.ready), [false, false, true])
    assert.equal(conflicted.members[0].approval, '已确认')
    assert.equal((await app.request('/api/freeze', { revision: 2 })).status, 409)
    assert.equal((await app.request('/api/edit', { revision: 1, id: 'lin', nickname: 'LINA', number: '07', size: 'S' })).status, 409)

    const repaired = await app.request('/api/edit', { revision: 2, id: 'kai', nickname: 'KAI', number: '12', size: 'M' })
    const current = await repaired.json()
    assert.deepEqual(current.members.map(member => member.ready), [true, false, true])
    assert.equal((await confirm(members[1].link, members[1].preview)).status, 409)
    assert.equal((await confirm(members[1].link, current.members[1].preview)).status, 200)
    assert.deepEqual(await (await app.request('/api/freeze', { revision: 3 })).json(), { version: 'R03' })
    const manifest = await (await app.request('/api/export/R03/manifest.json')).json()
    const proof = Buffer.from(await (await app.request('/api/export/R03/proof.html')).arrayBuffer())
    assert.equal(manifest.version, 'R03')
    assert.equal(manifest.files[0].sha256, createHash('sha256').update(proof).digest('hex'))
    assert.equal(await (await app.request('/api/export/R01/roster.csv')).text(), old)

    const redesign = await (await app.request('/api/design', { revision: 3, color: 'gray' })).json()
    assert.deepEqual(redesign.members.map(member => member.ready), [false, false, false])
    assert.equal(redesign.exportVersion, null)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('沙箱请求使用服务端同一身份和核销键，断线后并发重试只完成一次', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-payment-'))
  const dataFile = join(directory, 'sandbox.json')
  let purchased = false
  let calls = 0
  const requests = []
  const payment = createSandboxPayment({
    key: 'mock-key',
    entitlementId: 'ent_mock',
    fetcher: async (url, options) => {
      const body = JSON.parse(options.body)
      requests.push([url, body])
      assert.equal(options.headers.Authorization, 'Bearer mock-key')
      if (url.endsWith('/access')) {
        return Response.json({
          access: purchased ? 'granted' : 'purchase_required',
          entitlement: { type: 'quota', remaining: purchased ? 1 : 0 },
          purchase: { url: 'https://pay.watcha.cn/checkout/demo' }
        })
      }
      calls++
      if (calls === 1) throw new Error('connection lost')
      return Response.json({ consumed: 1, entitlement: { type: 'quota', remaining: 0 } })
    }
  })
  try {
    let store = openProjectStore(dataFile)
    let unlock = sandboxUnlock(store, payment)
    assert.deepEqual(await unlock(), { unlocked: false, purchaseUrl: 'https://pay.watcha.cn/checkout/demo' })
    purchased = true
    await assert.rejects(unlock(), /重试/)
    assert.equal(store.read().payment.pending, true)
    assert.equal(store.read().payment.unlocked, false)
    assert.equal(calls, 1)

    store = openProjectStore(dataFile)
    unlock = sandboxUnlock(store, payment)
    assert.deepEqual(await Promise.all([unlock(), unlock()]), [{ unlocked: true }, { unlocked: true }])
    assert.equal(calls, 2)
    assert.deepEqual(requests[2], requests[3])
    assert.equal(requests[0][1].user_id, requests[3][1].user_id)
    assert.deepEqual(store.read().payment, { pending: false, unlocked: true })
    assert.deepEqual(await unlock(), { unlocked: true })
    assert.equal(calls, 2)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('沙箱核销余额不足时保留草稿并重查购买入口，未知核销结果保留待恢复状态', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-payment-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const store = openProjectStore(join(directory, 'sandbox.json'))
  const keys = []
  let remaining = 1
  let consumeReply = 'insufficient'
  const payment = createSandboxPayment({
    key: 'mock-key',
    entitlementId: 'ent_mock',
    fetcher: async (url, options) => {
      const body = JSON.parse(options.body)
      assert.equal(body.user_id, store.read().ownerId)
      if (url.endsWith('/access')) {
        return Response.json({
          access: remaining ? 'granted' : 'purchase_required',
          entitlement: { type: 'quota', remaining },
          purchase: { url: 'https://pay.watcha.cn/checkout/retry' }
        })
      }
      keys.push(body.idempotency_key)
      if (consumeReply === 'insufficient') {
        // An unused unit was refunded after access returned its balance snapshot.
        remaining = 0
        return Response.json({ error: { code: 'insufficient_quota' } }, { status: 409 })
      }
      if (consumeReply === 'unknown') return Response.json(null)
      return Response.json({ consumed: 1, entitlement: { type: 'quota', remaining: 0 } })
    }
  })
  const unlock = sandboxUnlock(store, payment)
  const project = structuredClone(store.read().project)

  assert.deepEqual(await unlock(), { unlocked: false, purchaseUrl: 'https://pay.watcha.cn/checkout/retry' })
  assert.deepEqual(store.read().payment, { pending: false, unlocked: false })
  assert.deepEqual(store.read().project, project)

  remaining = 1
  consumeReply = 'unknown'
  await assert.rejects(unlock(), /原订单重试/)
  assert.deepEqual(store.read().payment, { pending: true, unlocked: false })

  consumeReply = 'success'
  assert.deepEqual(await unlock(), { unlocked: true })
  assert.equal(keys.length, 3)
  assert.equal(new Set(keys).size, 1)
})

test('组织者刷新后可看到待核销状态，项目仍锁定直到核销恢复', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-pending-view-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  let attempts = 0
  const payment = {
    async access() { return { remaining: 1 } },
    async consume() {
      if (attempts++ === 0) throw Error('核销结果未知')
      return true
    }
  }
  const file = join(directory, 'sandbox.json')
  let app = await start(file, payment)
  assert.equal((await app.request('/api/unlock', {})).status, 502)
  app = await start(file, payment)

  const pending = await (await app.request('/api/project')).json()
  assert.equal(pending.paymentPending, true)
  assert.equal(pending.unlocked, false)
  assert.equal(pending.members[0].link, null)
  assert.equal((await app.request('/api/unlock', {})).status, 200)

  const recovered = await (await app.request('/api/project')).json()
  assert.equal(recovered.paymentPending, false)
  assert.equal(recovered.unlocked, true)
  assert.ok(recovered.members[0].link)
})

test('沙箱组织入口隔离购买和成员解锁，重启后未解锁的组织仍可继续购买', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-payment-orgs-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const dataFile = join(directory, 'sandbox.json')
  const ownerA = openProjectStore(dataFile).read().ownerId
  const { organizerPath: orgB } = provisionOrganization(dataFile, '北岸社', 'nickname,number,size\nBEI,07,M')
  const balances = new Map([[ownerA, 1]])
  const consumedBy = []
  const payment = createSandboxPayment({
    key: 'mock-key',
    entitlementId: 'ent_mock',
    fetcher: async (url, options) => {
      const { user_id: userId } = JSON.parse(options.body)
      const remaining = balances.get(userId) ?? 0
      if (url.endsWith('/access')) {
        return Response.json({
          access: remaining ? 'granted' : 'purchase_required',
          entitlement: { type: 'quota', remaining },
          purchase: { url: 'https://pay.watcha.cn/checkout/demo' }
        })
      }
      assert.equal(remaining, 1)
      balances.set(userId, 0)
      consumedBy.push(userId)
      return Response.json({ consumed: 1, entitlement: { type: 'quota', remaining: 0 } })
    }
  })
  let app = await start(dataFile, payment)
  let requestB = await app.signIn(orgB)
  const projectB = await (await requestB('/api/project')).json()
  assert.equal(projectB.mode, 'sandbox')

  const unlockB = '/api/projects/' + projectB.id + '/unlock'
  const wrongProject = await app.request(unlockB, {})
  assert.equal(wrongProject.status, 403)
  const [purchaseB, unlockA] = await Promise.all([
    requestB(unlockB, { user_id: ownerA }),
    app.request('/api/unlock', {})
  ])
  assert.deepEqual(await purchaseB.json(), { unlocked: false, purchaseUrl: 'https://pay.watcha.cn/checkout/demo' })
  assert.deepEqual(await unlockA.json(), { unlocked: true })

  app = await start(dataFile, payment)
  requestB = await app.signIn(orgB)
  const restoredB = await (await requestB('/api/project')).json()
  assert.equal(restoredB.id, projectB.id)
  assert.equal(restoredB.unlocked, false)
  assert.equal(restoredB.members[0].link, null)
  assert.deepEqual(await (await requestB(unlockB, {})).json(), {
    unlocked: false, purchaseUrl: 'https://pay.watcha.cn/checkout/demo'
  })
  assert.equal((await (await app.request('/api/project')).json()).unlocked, true)
  assert.deepEqual(consumedBy, [ownerA])
})

test('供应商按新版清单定位混入的旧版名单', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'teamproof-supplier-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const { request } = await start(join(directory, 'project.json'))
  async function json(path, body, owner) {
    const response = await request(path, body, owner)
    assert.equal(response.status, 200, path)
    return response.json()
  }
  async function download(version, name) {
    const response = await request(`/api/export/${version}/${name}?download`)
    assert.equal(response.status, 200, name)
    const header = response.headers.get('content-disposition')
    assert.match(header, /^attachment; filename="[^"]+"$/)
    return { name: header.split('"')[1], bytes: Buffer.from(await response.arrayBuffer()) }
  }

  await json('/api/unlock', {})
  const project = await json('/api/project')
  for (const member of project.members) {
    await json('/api' + member.link, { preview: member.preview }, false)
  }
  const old = await json('/api/freeze', { revision: project.revision })
  const oldCsv = await download(old.version, 'roster.csv')

  const member = project.members[0]
  const edited = await json('/api/edit', {
    revision: project.revision, id: member.id, nickname: 'LINA', number: member.number, size: member.size
  })
  const changed = edited.members.find(row => row.id === member.id)
  await json('/api' + changed.link, { preview: changed.preview }, false)
  const current = await json('/api/freeze', { revision: edited.revision })
  assert.notEqual(current.version, old.version)

  const html = await download(current.version, 'proof.html')
  const csv = await download(current.version, 'roster.csv')
  const manifest = JSON.parse((await download(current.version, 'manifest.json')).bytes.toString('utf8'))
  assert.equal(manifest.version, current.version)
  assert.deepEqual(manifest.files.map(file => file.filename).sort(), [html.name, csv.name].sort())

  const received = new Map([[html.name, html.bytes], [csv.name, csv.bytes]])
  function mismatches() {
    return manifest.files.filter(({ filename, sha256 }) =>
      createHash('sha256').update(received.get(filename)).digest('hex') !== sha256
    ).map(file => file.filename)
  }
  assert.deepEqual(mismatches(), [])
  received.set(csv.name, oldCsv.bytes)
  assert.deepEqual(mismatches(), ['TP-DEMO-01-R02-roster.csv'])
})
