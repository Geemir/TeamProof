import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createTeamProofServer } from '../server.js'
import { provisionOrganization } from '../src/organizations.js'
import { planChange } from '../src/changes.js'
import { sampleProject } from '../src/proof.js'

test('升级前的项目沿用组织者和成员链接，并从原确认值计算第一次修订差异', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'teamproof-legacy-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'simulation.json')
  const project = sampleProject()
  project.members[0].approval = 'lin/1/1'
  await writeFile(
    file,
    JSON.stringify({
      project,
      ownerId: 'previous-owner',
      ownerToken: 'previous-entry',
      memberTokens: { lin: 'previous-member' },
      payment: { unlocked: true, pending: false },
      snapshots: {},
    }),
  )
  const { server, organizerPath } = createTeamProofServer({ dataFile: file })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  assert.equal(organizerPath, '/organizer/previous-entry')
  const login = await fetch(base + organizerPath, { redirect: 'manual' })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const edit = await fetch(base + '/api/edit', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'lin', revision: 1, nickname: 'LINA', number: '07', size: 'S' }),
  })
  assert.equal(edit.status, 200)
  const view = await (await fetch(base + '/api/member/previous-member')).json()
  assert.equal(view.member.approval, '修改后待复核')
  assert.deepEqual(view.member.differences, [{ field: 'nickname', before: 'LIN', after: 'LINA' }])
})

test('两个组织、12 件衣服：所见版本、变更范围与重启恢复', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'teamproof-orgs-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'simulation.json')
  const csv = [
    'nickname,number,size',
    ...Array.from({ length: 12 }, (_, i) => 'TEAM' + i + ',' + String(i + 1).padStart(2, '0') + ',M'),
  ].join('\n')
  const org = provisionOrganization(file, '北岸社', csv)
  let service, base
  async function start() {
    service = createTeamProofServer({ dataFile: file })
    service.server.listen(0, '127.0.0.1')
    await once(service.server, 'listening')
    base = 'http://127.0.0.1:' + service.server.address().port
  }
  const stop = () => new Promise((resolve) => service.server.close(resolve))
  await start()
  t.after(stop)
  const login = async (path) =>
    (await fetch(base + path, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]
  const a = await login(service.organizerPath),
    b = await login(org.organizerPath)
  const req = (path, cookie, body) =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
  const get = async (cookie) => (await req('/api/project', cookie)).json()
  const team = await get(b),
    first = await get(a)
  assert.notEqual(first.organization.id, team.organization.id)
  assert.equal(team.members.length, 12)
  const path = '/api/projects/' + team.id
  assert.equal((await req(path + '/project', a)).status, 403)
  assert.equal((await req(path + '/unlock', a, {})).status, 403)
  assert.equal((await req(path + '/unlock', b, {})).status, 200)
  assert.equal((await get(a)).unlocked, false)
  const previous = (await get(b)).members
  for (const m of previous) {
    const page = await (await req('/api' + m.link)).json()
    assert.equal(page.member.id, m.id)
    assert.equal(page.members, undefined)
    assert.equal((await req('/api' + m.link, null, { preview: m.preview })).status, 200)
  }
  const approved = await get(b),
    who = approved.members[0]
  const edit = {
    id: who.id,
    nickname: 'NEW',
    number: who.number,
    size: who.size,
    revision: approved.revision,
  }
  const forecast = planChange(approved, 'member', edit)
  assert.deepEqual(forecast.affectedIds, [who.id])
  const responses = await Promise.all([
    req(path + '/edit', b, edit),
    req(path + '/edit', b, { ...edit, nickname: 'OTHER' }),
  ])
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  let saved = await get(b)
  assert.deepEqual(
    saved.members.filter((m) => !m.ready).map((m) => m.id),
    forecast.affectedIds,
  )
  assert.deepEqual(saved.lastChange.affectedIds, forecast.affectedIds)
  const delta = saved.members[0].differences[0]
  assert.deepEqual(delta, { field: 'nickname', before: who.nickname, after: saved.members[0].nickname })
  assert.equal((await req('/api' + who.link, null, { preview: who.preview })).status, 409)
  assert.equal((await req('/api' + who.link, null, { preview: saved.members[0].preview })).status, 200)
  saved = await get(b)
  const design = { color: saved.color, badge: 'shield', revision: saved.revision }
  const publicImpact = planChange(saved, 'design', design)
  const revised = await (await req(path + '/design', b, design)).json()
  assert.equal(publicImpact.affectedIds.length, 12)
  assert.deepEqual(
    revised.members.filter((m) => !m.ready).map((m) => m.id),
    publicImpact.affectedIds,
  )
  assert.equal(revised.members[11].differences[0].field, 'badge')
  assert.equal((await req(path + '/export/R01/manifest.json', a)).status, 403)
  assert.equal((await req(path + '/history', a)).status, 403)
  assert.deepEqual(
    (await (await req(path + '/history', b)).json()).map((c) => c.affectedIds.length),
    [1, 12],
  )
  const other = await (await req('/api' + who.link)).json()
  assert.deepEqual(other.member.differences, revised.members[0].differences)
  assert.ok(!JSON.stringify(other).includes('TEAM11'))
  await stop()
  await start()
  assert.deepEqual(await get(b), revised)
  assert.equal((await req('/api' + who.link, null, { preview: other.member.preview })).status, 200)
  assert.deepEqual(await get(a), first)
})
