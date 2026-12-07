import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { studioCandidates } from './src/studio-api.js'
import { timingSafeEqual } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { approve, changeColor, previewKey, reviseMember, rosterErrors, status } from './src/proof.js'
import { openProjectStore } from './src/store.js'
import { createSandboxPayment, sandboxUnlock } from './src/payment.js'
import { deliveryFiles, freezeSnapshot } from './src/delivery.js'

const assets = new Map([
  ['/', ['web/index.html', 'text/html']],
  ['/studio', ['web/studio.html', 'text/html']],
  ['/studio.css', ['web/studio.css', 'text/css']],
  ['/studio-app.js', ['web/studio-app.js', 'text/javascript']],
  ['/studio-render.js', ['web/studio-render.js', 'text/javascript']],
  ['/preflight-panel.js', ['web/preflight-panel.js', 'text/javascript']],
  ['/inspect-print.js', ['web/inspect-print.js', 'text/javascript']],
  ['/src/preflight.js', ['src/preflight.js', 'text/javascript']],
  ['/examples/preflight.csv', ['examples/preflight.csv', 'text/csv']],
  ['/src/studio.js', ['src/studio.js', 'text/javascript']],
  ['/app.js', ['web/app.js', 'text/javascript']],
  ['/style.css', ['web/style.css', 'text/css']]
])
const sizes = ['XS', 'S', 'M', 'L', 'XL', '2XL']

function sameToken(candidate, secret) {
  if (typeof candidate !== 'string') return false
  const actual = Buffer.from(candidate)
  const expected = Buffer.from(secret)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function error(statusCode, message) {
  return Object.assign(new Error(message), { statusCode })
}

function json(response, result, code = 200) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(result))
}

async function jsonBody(request, origin) {
  if ((request.headers.origin && request.headers.origin !== origin) ||
    request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw error(403, '请从当前页面提交')
  }
  let length = 0
  const chunks = []
  for await (const chunk of request) {
    length += chunk.length
    if (length > 4096) throw error(413, '请求数据太长')
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString())
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
    return body
  } catch {
    throw error(400, '无法读取提交内容')
  }
}

function memberView(project, member, issues) {
  const approval = status(project, member)
  return {
    id: member.id,
    nickname: member.nickname,
    number: member.number,
    size: member.size,
    preview: previewKey(project, member),
    approval,
    issues,
    ready: approval === '已确认' && issues.length === 0
  }
}

function projectView(state) {
  const { project } = state
  const issues = rosterErrors(project.members)
  const members = project.members.map(member => ({
    ...memberView(project, member, issues.get(member.id)),
    link: state.payment.unlocked ? '/member/' + state.memberTokens[member.id] : null
  }))
  const version = 'R' + String(project.revision).padStart(2, '0')
  return {
    id: project.id, name: project.name, garment: project.garment,
    revision: project.revision, designVersion: project.designVersion, color: project.color,
    unlocked: state.payment.unlocked,
    exportVersion: state.snapshots[version] ? version : null,
    members
  }
}

export function createTeamProofServer({ dataFile, payment = null }) {
  const store = openProjectStore(dataFile)
  const unlock = payment ? sandboxUnlock(store, payment) : null
  const mode = payment ? 'sandbox' : 'simulation'

  async function handleRequest(request, response, origin) {
    try {
      if (request.headers.host !== new URL(origin).host) throw error(403, '请使用启动时显示的本机地址')
      const { pathname, searchParams } = new URL(request.url, origin)
      const method = request.method
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Referrer-Policy', 'no-referrer')
      response.setHeader('X-Content-Type-Options', 'nosniff')
      response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
      const state = store.read()

      const entry = pathname.match(/^\/organizer\/([\w-]+)$/)
      if (method === 'GET' && entry && sameToken(entry[1], state.ownerToken)) {
        response.writeHead(303, {
          Location: '/',
          'Set-Cookie': 'teamproof-owner=' + state.ownerToken + '; Path=/; HttpOnly; SameSite=Strict'
        }).end()
        return
      }

      if (pathname === '/api/studio/candidates') return await studioCandidates(request, response)

      const memberPage = /^\/member\/[\w-]+$/.test(pathname)
      const asset = assets.get(memberPage ? '/' : pathname)
      if (method === 'GET' && asset) {
        const contents = await readFile(new URL(asset[0], import.meta.url))
        response.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8' }).end(contents)
        return
      }

      const memberRoute = pathname.match(/^\/api\/member\/([\w-]+)$/)
      if (memberRoute) {
        const memberId = Object.keys(state.memberTokens).find(id => sameToken(memberRoute[1], state.memberTokens[id]))
        if (!state.payment.unlocked || !memberId) throw error(404, '成员链接无效')
        if (method === 'POST') {
          const body = await jsonBody(request, origin)
          store.update(draft => {
            const member = draft.project.members.find(person => person.id === memberId)
            const previousApproval = member.approval
            try {
              approve(draft.project, memberId, body.preview)
            } catch (cause) {
              throw error(409, cause.message)
            }
            if (previousApproval !== member.approval) member.confirmedAt = new Date().toISOString()
          })
        } else if (method !== 'GET') {
          throw error(405, '请求方式无效')
        }
        const { project } = store.read()
        const member = project.members.find(person => person.id === memberId)
        return json(response, {
          team: project.name, garment: project.garment, color: project.color,
          member: memberView(project, member, rosterErrors(project.members).get(member.id))
        })
      }

      if (!pathname.startsWith('/api/')) throw error(404, '找不到页面')
      const cookie = request.headers.cookie?.match(/(?:^|;\s*)teamproof-owner=([\w-]+)/)?.[1]
      if (!sameToken(cookie, state.ownerToken)) throw error(401, '请用终端显示的组织者链接打开项目')

      if (method === 'GET' && pathname === '/api/project') {
        return json(response, { ...projectView(state), mode })
      }

      const exportRoute = pathname.match(/^\/api\/export\/(R\d+)\/(proof\.html|roster\.csv|manifest\.json)$/)
      if (method === 'GET' && exportRoute) {
        const snapshot = state.snapshots[exportRoute[1]]
        if (!snapshot) throw error(404, '找不到已冻结的版本')
        const file = deliveryFiles(snapshot)[exportRoute[2]]
        response.setHeader('Content-Type', file.type)
        if (exportRoute[2] !== 'proof.html' || searchParams.has('download')) {
          response.setHeader('Content-Disposition', 'attachment; filename="' + file.filename + '"')
        }
        return response.end(file.contents)
      }

      if (method !== 'POST') throw error(404, '找不到接口')
      const body = await jsonBody(request, origin)
      if (pathname === '/api/unlock') {
        if (unlock) {
          try {
            return json(response, await unlock())
          } catch (cause) {
            throw error(502, cause.message)
          }
        }
        store.update(draft => { draft.payment.unlocked = true })
        return json(response, { unlocked: true })
      }

      if (!['/api/edit', '/api/design', '/api/freeze'].includes(pathname)) throw error(404, '找不到接口')
      const result = store.update(draft => {
        const { project } = draft
        if (body.revision !== project.revision) throw error(409, '项目已有人修改，请刷新后再提交')
        if (pathname === '/api/freeze') {
          const blockers = [...rosterErrors(project.members).values()].flat()
          if (!draft.payment.unlocked) throw error(409, '请先解锁本单')
          if (blockers.length) throw error(409, '名单存在阻断项，请先修正')
          if (project.members.some(member => status(project, member) !== '已确认')) {
            throw error(409, '仍有成员待确认')
          }
          const snapshot = freezeSnapshot(project)
          draft.snapshots[snapshot.version] ??= snapshot
          return { version: snapshot.version }
        }
        if (pathname === '/api/design') {
          if (!['indigo', 'gray'].includes(body.color)) throw error(400, '未知配色')
          const before = project.designVersion
          changeColor(project, body.color)
          if (before !== project.designVersion) project.revision++
        } else {
          const member = project.members.find(person => person.id === body.id)
          if (!member || typeof body.nickname !== 'string' || body.nickname.length > 40 ||
            /[\r\n\t]/.test(body.nickname) || typeof body.number !== 'string' ||
            body.number.length > 2 || !sizes.includes(body.size)) {
            throw error(400, '请检查昵称、号码或尺码')
          }
          const before = member.version
          reviseMember(member, body.nickname, body.number, body.size)
          if (before !== member.version) {
            project.revision++
            delete member.confirmedAt
          }
        }
        return projectView(draft)
      })
      return json(response, pathname === '/api/freeze' ? result : { ...result, mode })
    } catch (cause) {
      if (!response.headersSent) json(response, { error: cause.statusCode ? cause.message : '服务暂时无法完成请求' }, cause.statusCode ?? 500)
      else response.end()
    }
  }
  const server = createServer((request, response) => {
    return handleRequest(request, response, 'http://127.0.0.1:' + server.address().port)
  })

  return { server, handleRequest, organizerPath: '/organizer/' + store.read().ownerToken }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const key = process.env.TEAMPROOF_WATCHA_SANDBOX_KEY
  const entitlementId = process.env.TEAMPROOF_WATCHA_SANDBOX_ENTITLEMENT_ID
  if (Boolean(key) !== Boolean(entitlementId)) throw new Error('爱猹收沙箱需要同时配置服务端 Key 与权益 ID')
  const payment = key ? createSandboxPayment({ key, entitlementId }) : null
  const file = payment ? 'sandbox.json' : 'simulation.json'
  const dataFile = resolve(process.env.TEAMPROOF_DATA_DIR || '.teamproof', file)
  const { server, organizerPath } = createTeamProofServer({ dataFile, payment })
  server.listen(Number(process.env.PORT ?? 3000), '127.0.0.1', () => {
    console.log('队样组织者入口 http://127.0.0.1:' + server.address().port + organizerPath)
    console.log(payment ? '支付模式：爱猹收沙箱' : '支付模式：本地模拟，无真实扣款')
  })
}
