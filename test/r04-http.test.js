import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const entry = fileURLToPath(new URL('../server.js', import.meta.url))

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  const closed = once(child, 'close')
  child.kill()
  await closed
}

async function launch(dataDir) {
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, PORT: '0', TEAMPROOF_DATA_DIR: dataDir, TEAMPROOF_WATCHA_SANDBOX_KEY: '', TEAMPROOF_WATCHA_SANDBOX_ENTITLEMENT_ID: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let stderr = ''
  child.stderr.on('data', chunk => { stderr += chunk })
  const lines = createInterface({ input: child.stdout })
  try {
    const url = await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Server did not start: ' + stderr)), 5000)
      deadline.unref()
      const fail = () => { clearTimeout(deadline); reject(new Error('Server did not start: ' + stderr)) }
      child.once('error', fail)
      child.once('close', fail)
      lines.on('line', line => {
        const match = line.match(/^队样组织者入口 (http:\/\/127\.0\.0\.1:\d+\/organizer\/[\w-]+)$/)
        if (match) { clearTimeout(deadline); resolve(new URL(match[1])) }
      })
    })
    const signedIn = await fetch(url, { redirect: 'manual' })
    assert.equal(signedIn.status, 303)
    const cookie = signedIn.headers.get('set-cookie').split(';')[0]
    const request = (path, body, owner = true) => fetch(new URL(path, url), {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(owner ? { cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json', origin: url.origin })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    return { child, request, organizerPath: url.pathname }
  } catch (error) {
    await stop(child)
    throw error
  }
}

async function asJson(response, expectedStatus = 200) {
  assert.equal(response.status, expectedStatus)
  return response.json()
}

test('R04 真实 HTTP 演练：同一服务提供四视图与预检，逐件确认及快照可跨进程恢复', { timeout: 20000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'teamproof-r04-http-'))
  let app
  try {
    app = await launch(directory)
    const entryPath = app.organizerPath
    const get = () => app.request('/api/project').then(asJson)
    const agree = member => app.request('/api' + member.link, { preview: member.preview }, false)
    const edit = (revision, id, nickname, number, size) => app.request('/api/edit', { revision, id, nickname, number, size }).then(asJson)
    const freeze = revision => app.request('/api/freeze', { revision })
    const files = ['proof.html', 'roster.csv', 'manifest.json']
    const download = async filename => {
      const response = await app.request('/api/export/R04/' + filename)
      assert.equal(response.status, 200)
      return Buffer.from(await response.arrayBuffer())
    }
    const homepage = await app.request('/')
    assert.equal(homepage.status, 200)
    assert.match(await homepage.text(), /id="app"/)
    const index = await app.request('/app.js')
    assert.match(await index.text(), /打开四视图编辑器与整队预检/)
    for (const path of ['/studio', '/studio-app.js', '/preflight-panel.js', '/src/preflight.js', '/examples/preflight.csv']) {
      assert.equal((await app.request(path, undefined, false)).status, 200, path)
    }
    assert.equal((await app.request('/api/studio/candidates', undefined, false)).status, 405)

    const initial = await get()
    assert.equal(initial.id, 'TP-DEMO-01')
    assert.equal(initial.mode, 'simulation')
    assert.equal(initial.unlocked, false)
    assert.equal((await app.request('/api/unlock', {})).status, 200)
    const members = (await get()).members
    const conflict = await edit(1, 'kai', 'KAI', '7', 'M')
    assert.deepEqual(conflict.members.map(m => m.issues), [['与队友重号'], ['与队友重号'], []])
    assert.equal(conflict.members[0].number, '07')
    assert.equal((await freeze(2)).status, 409)

    const repaired = await edit(2, 'kai', 'KAI', '12', 'M')
    await stop(app.child)
    app = await launch(directory)
    assert.equal(app.organizerPath, entryPath)
    assert.equal((await get()).unlocked, true)
    assert.deepEqual((await get()).members, repaired.members)
    const memberView = await asJson(await app.request('/api' + members[0].link, undefined, false))
    assert.equal(memberView.member.nickname, 'LIN')
    assert.equal(memberView.members, undefined)
    assert.ok(!JSON.stringify(memberView).includes('KAI'))
    for (const member of repaired.members) assert.equal((await agree(member)).status, 200)
    assert.deepEqual((await get()).members.map(m => m.ready), [true, true, true])

    const revised = await edit(3, 'lin', 'LINA', '07', 'S')
    assert.deepEqual(revised.members.map(m => m.ready), [false, true, true])
    assert.equal((await agree(repaired.members[0])).status, 409)
    assert.equal((await freeze(4)).status, 409)
    assert.equal((await agree(revised.members[0])).status, 200)
    assert.deepEqual(await asJson(await freeze(4)), { version: 'R04' })
    const originals = await Promise.all(files.map(download))
    assert.match(originals[1].toString(), /"LINA","07","S"/)
    const manifest = JSON.parse(originals[2])
    assert.equal(manifest.version, 'R04')
    assert.deepEqual(manifest.files.map(f => f.sha256), originals.slice(0, 2).map(f => createHash('sha256').update(f).digest('hex')))

    await stop(app.child)
    app = await launch(directory)
    assert.deepEqual(await asJson(await freeze(4)), { version: 'R04' })
    const future = await edit(4, 'lin', 'LIN', '07', 'S')
    assert.equal(future.revision, 5)
    assert.equal(future.exportVersion, null)
    assert.deepEqual(await Promise.all(files.map(download)), originals)
  } finally {
    if (app) await stop(app.child)
    await rm(directory, { recursive: true, force: true })
  }
})
