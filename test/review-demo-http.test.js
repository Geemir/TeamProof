import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createTeamProofServer } from '../server.js'
import { installedEdge, withEdgePage } from '../src/edge-preflight.js'
import { template } from '../src/studio.js'

test('本地网页试单：Edge 首页建单，成员逐件确认并下载同版四视图包',
  { skip: !installedEdge(), timeout: 180000 }, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'teamproof-review-browser-'))
    const { server } = createTeamProofServer({ dataFile: join(directory, 'review-demo.json'), demoEnabled: true })
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const origin = 'http://127.0.0.1:' + server.address().port
      const project = await withEdgePage(origin, async command => {
        await command('Page.navigate', { url: origin + '/' })
        // Wait for the frontend's session check before clicking the real entry control.
        let clicked = false
        for (let i = 0; i < 100 && !clicked; i++) {
          const reply = await command('Runtime.evaluate', {
            expression: `(() => {
              const button = [...document.querySelectorAll('button')].find(
                element => element.textContent === '用三人示例试跑'
              )
              if (!button) return false
              button.click()
              return true
            })()`,
            returnByValue: true
          })
          clicked = reply.result.value
          if (!clicked) await delay(50)
        }
        assert.equal(clicked, true, '首页应显示三人试单按钮')
        const reply = await command('Runtime.evaluate', {
          expression: `(async () => {
            for (let attempt = 0; attempt < 100; attempt++) {
              const response = await fetch('/api/project')
              if (response.ok && document.querySelector('#roster')) return response.json()
              await new Promise(resolve => setTimeout(resolve, 50))
            }
            throw new Error('组织者页未加载独立项目')
          })()`,
          awaitPromise: true,
          returnByValue: true
        })
        assert.ok(!reply.exceptionDetails, reply.exceptionDetails?.exception?.description)
        const cookies = await command('Network.getCookies', { urls: [origin] })
        const cookie = cookies.cookies.find(item => item.name === 'teamproof-owner')
        return { ...reply.result.value, cookie: cookie.name + '=' + cookie.value }
      })
      assert.equal(project.demo, true)
      assert.equal(project.mode, 'simulation')
      assert.equal(project.members.length, 3)
      const base = '/api/projects/' + project.id
      const request = (path, body, owner = true) => fetch(origin + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          ...(owner ? { cookie: project.cookie } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json', origin })
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
      const readProject = async () => {
        const response = await request(base + '/project')
        assert.equal(response.status, 200)
        return response.json()
      }
      const design = template()
      const bindings = { nickname: design.views.back[0].id, number: design.views.back[1].id }
      assert.equal((await request(base + '/unlock', {})).status, 200)
      assert.equal((await request(base + '/publish-proof', { revision: project.revision, design, bindings })).status, 200)
      const published = await readProject()
      for (const member of published.members) {
        const page = await request('/api' + member.link, undefined, false)
        assert.equal(page.status, 200)
        const proof = await page.json()
        assert.equal(proof.member.id, member.id)
        assert.equal(proof.members, undefined)
        assert.equal(Object.keys(proof.design.views).length, 4)
        assert.equal((await request('/api' + member.link, { preview: proof.member.preview }, false)).status, 200)
      }
      const preflight = await request(base + '/preflight', { revision: published.revision })
      assert.equal(preflight.status, 200)
      assert.deepEqual((await preflight.json()).issues, [])
      const freeze = await request(base + '/freeze', { revision: published.revision })
      assert.equal(freeze.status, 200)
      const { version } = await freeze.json()
      const delivery = base + '/supplier/' + version + '/'
      const download = async name => {
        const response = await request(delivery + name)
        assert.equal(response.status, 200, name)
        return Buffer.from(await response.arrayBuffer())
      }
      const manifest = JSON.parse(await download('manifest.json'))
      assert.equal(manifest.version, version)
      assert.equal(manifest.files.length, 4)
      assert.equal((await download('proof.pdf')).subarray(0, 5).toString(), '%PDF-')
      assert.match((await download('roster.csv')).toString(), /"LIN","07","S"/)
      for (const record of manifest.files) {
        const name = record.filename.slice((project.id + '-' + version + '-').length)
        assert.equal(createHash('sha256').update(await download(name)).digest('hex'), record.sha256)
      }
    } finally {
      if (server.listening) await new Promise(resolve => server.close(resolve))
      await rm(directory, { recursive: true, force: true })
    }
  })
