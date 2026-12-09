import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { studioCandidates } from './src/studio-api.js'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { approve, previewKey, reviseMember, rosterErrors, sizes, status } from './src/proof.js'
import { organizationStores } from './src/organizations.js'
import { badgeLabels, differences, planChange, printValues } from './src/changes.js'
import { alipayUnlock, createAlipayPayment, createSandboxPayment, sandboxUnlock } from './src/payment.js'
import { deliveryFiles, freezeSnapshot } from './src/delivery.js'
import { personalized, publication } from './src/studio.js'
import { isDeepStrictEqual } from 'node:util'
import { inspectInEdge } from './src/edge-preflight.js'
import { supplierPackages, supplierTypes } from './src/supplier-package.js'
import { rules, currentInspection, freezeBlockers, freezeFourViews, versionOf } from './src/proof-freeze.js'

const assets = new Map([
  ['/', ['web/index.html', 'text/html']],
  ['/studio', ['web/studio.html', 'text/html']],
  ['/studio.css', ['web/studio.css', 'text/css']],
  ['/studio-app.js', ['web/studio-app.js', 'text/javascript']],
  ['/studio-render.js', ['web/studio-render.js', 'text/javascript']],
  ['/preflight-panel.js', ['web/preflight-panel.js', 'text/javascript']],
  ['/inspect-print.js', ['web/inspect-print.js', 'text/javascript']],
  ['/supplier-art.js', ['web/supplier-art.js', 'text/javascript']],
  ['/src/preflight.js', ['src/preflight.js', 'text/javascript']],
  ['/examples/preflight.csv', ['examples/preflight.csv', 'text/csv']],
  ['/src/studio.js', ['src/studio.js', 'text/javascript']],
  ['/src/changes.js', ['src/changes.js', 'text/javascript']],
  ['/src/proof.js', ['src/proof.js', 'text/javascript']],
  ['/app.js', ['web/app.js', 'text/javascript']],
  ['/style.css', ['web/style.css', 'text/css']]
])

function error(statusCode, message) {
  return Object.assign(new Error(message), { statusCode })
}

function json(response, result, code = 200) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(result))
}

async function jsonBody(request, origin, limit = 4096) {
  if ((request.headers.origin && request.headers.origin !== origin) ||
    request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw error(403, '请从当前页面提交')
  }
  let length = 0
  const chunks = []
  for await (const chunk of request) {
    length += chunk.length
    if (length > limit) throw error(413, '请求数据太长')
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
    differences: member.confirmedValues ? differences(member.confirmedValues, printValues(project, member)) : [],
    issues,
    ready: approval === '已确认' && issues.length === 0
  }
}

function projectView(state, price = '19.90') {
  const { project } = state
  const issues = rosterErrors(project.members)
  const members = project.members.map(member => ({
    ...memberView(project, member, issues.get(member.id)),
    link: state.payment.unlocked ? '/member/' + state.memberTokens[member.id] : null
  }))
  const version = versionOf(project.revision)
  const snapshot = state.snapshots[version]
  return {
    id: project.id, name: project.name, garment: project.garment,
    organization: state.organization, badge: project.badge ?? 'none', lastChange: state.history?.at(-1) ?? null,
    revision: project.revision, designVersion: project.designVersion, color: project.color,
    unlocked: state.payment.unlocked,
    tradeNo: state.payment.tradeNo ?? null,
    price,
    hasPublishedProof: !!project.publishedProof,
    exportVersion: snapshot && !snapshot.kind ? version : null,
    ...(project.publishedProof && {
      inspection: currentInspection(state), freezeBlockers: freezeBlockers(state),
      frozenVersion: snapshot?.kind === 'four-view' ? version : null,
      frozenProofs: Object.keys(state.snapshots).filter(key => state.snapshots[key].kind === 'four-view')
    }),
    members
  }
}

export function createTeamProofServer({
  dataFile,
  payment = null,
  paymentMode = null,
  alipay = null,
  publicHost = false,
  inspect = inspectInEdge,
  renderSupplier
}) {
  const supplierFile = supplierPackages(dataFile, renderSupplier)
  const registry = organizationStores(dataFile)
  const unlockers = new WeakMap()
  const checking = new WeakMap()
  const mode = paymentMode ?? (alipay ? 'live' : (payment ? 'sandbox' : 'simulation'))
  const price = alipay?.amount ?? (Number.isFinite(Number(process.env.TEAMPROOF_PRICE)) && Number(process.env.TEAMPROOF_PRICE) > 0
    ? Number(process.env.TEAMPROOF_PRICE).toFixed(2)
    : '19.90')

  async function handleRequest(request, response, origin) {
    try {
      if (publicHost && request.headers.host) {
        const proto = request.headers['x-forwarded-proto']?.split(',')[0]?.trim() || 'https'
        origin = proto + '://' + request.headers.host
      } else if (request.headers.host !== new URL(origin).host) {
        throw error(403, '请使用启动时显示的本机地址')
      }
      const url = new URL(request.url, origin)
      let pathname = url.pathname
      const searchParams = url.searchParams
      const method = request.method
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('Referrer-Policy', 'no-referrer')
      response.setHeader('X-Content-Type-Options', 'nosniff')
      response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
      const cookie = request.headers.cookie?.match(/(?:^|;\s*)teamproof-owner=([\w-]+)/)?.[1]
      const ownerStore = registry.owner(cookie)

      if (pathname === '/api/alipay/notify' && method === 'POST' && alipay) {
        let length = 0
        const chunks = []
        for await (const chunk of request) {
          length += chunk.length
          if (length > 16384) throw error(413, '通知内容过长')
          chunks.push(chunk)
        }
        const params = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))
        if (alipay.hasPublicKey && !alipay.verifyNotify(params)) {
          return response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('failure')
        }
        if (['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(params.trade_status) && params.out_trade_no) {
          const primaryState = registry.primary.read()
          if (primaryState.payment.outTradeNo === params.out_trade_no) {
            registry.primary.update(draft => {
              draft.payment.pending = false
              draft.payment.unlocked = true
              if (params.trade_no) draft.payment.tradeNo = params.trade_no
            })
          }
        }
        return response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('success')
      }

      const entry = pathname.match(/^\/organizer\/([\w-]+)$/)
      if (method === 'GET' && entry && registry.owner(entry[1])) {
        const secure = origin.startsWith('https://') ? '; Secure' : ''
        response.writeHead(303, {
          Location: '/',
          'Set-Cookie': 'teamproof-owner=' + entry[1] + '; Path=/; HttpOnly; SameSite=Lax' + secure
        }).end()
        return
      }

      if (pathname === '/canvas-check' && method === 'GET') {
        return response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><title>画布预检</title>')
      }
      if (pathname === '/api/studio/candidates') return await studioCandidates(request, response)
      if (pathname === '/api/studio/context' && method === 'GET') {
        const activeStore = ownerStore ?? (publicHost ? registry.primary : null)
        const namespace = activeStore === registry.primary ? '' : (activeStore?.read().organization.id ?? 'guest') + '.'
        const project = activeStore?.read().project
        return json(response, { namespace, ...(project && {
          projectId: project.id, revision: project.revision, published: project.publishedProof ?? null
        }) })
      }

      const memberPage = /^\/member\/[\w-]+$/.test(pathname)
      const asset = assets.get(memberPage ? '/' : pathname)
      if (method === 'GET' && asset) {
        const contents = await readFile(new URL(asset[0], import.meta.url))
        const headers = { 'Content-Type': asset[1] + '; charset=utf-8' }
        if (publicHost && pathname === '/' && !ownerStore) {
          const secure = origin.startsWith('https://') ? '; Secure' : ''
          headers['Set-Cookie'] = 'teamproof-owner=' + registry.primary.read().ownerToken + '; Path=/; HttpOnly; SameSite=Lax' + secure
        }
        response.writeHead(200, headers).end(contents)
        return
      }

      const memberRoute = pathname.match(/^\/api\/member\/([\w-]+)$/)
      if (memberRoute) {
        const target = registry.member(memberRoute[1])
        if (!target || !target.store.read().payment.unlocked) throw error(404, '成员链接无效')
        const { store, id: memberId } = target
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
            member.confirmedValues = printValues(draft.project, member)
          })
        } else if (method !== 'GET') {
          throw error(405, '请求方式无效')
        }
        const { project } = store.read()
        const member = project.members.find(person => person.id === memberId)
        return json(response, {
          team: project.name, garment: project.garment, color: project.color, badge: project.badge ?? 'none',
          ...(project.publishedProof && {
            designVersion: project.designVersion,
            design: personalized(project.publishedProof.design, {
              printedNickname: member.nickname, printedNumber: member.number
            }, project.publishedProof.bindings)
          }),
          member: memberView(project, member, rosterErrors(project.members).get(member.id))
        })
      }

      if (!pathname.startsWith('/api/')) throw error(404, '找不到页面')
      const store = ownerStore
      if (!store) throw error(401, '请用终端显示的组织者链接打开项目')
      const state = store.read()
      const scoped = pathname.match(/^\/api\/projects\/([\w-]+)(\/.*)$/)
      if (scoped) {
        if (scoped[1] !== state.project.id) throw error(403, '组织者会话与当前项目不符，请重新打开自己的项目入口')
        pathname = '/api' + scoped[2]
      } else if (store !== registry.primary && !(method === 'GET' && pathname === '/api/project')) {
        throw error(403, '请使用组织者页面中属于本项目的入口')
      }

      if (method === 'GET' && pathname === '/api/project') {
        return json(response, { ...projectView(state, price), mode })
      }
      if (method === 'GET' && pathname === '/api/history') {
        return json(response, state.history ?? [])
      }

      const frozen = pathname.match(/^\/api\/snapshots\/(R\d+)$/)
      if (frozen && method === 'GET') {
        const snapshot = state.snapshots[frozen[1]]
        if (snapshot?.kind !== 'four-view') throw error(404, '找不到四视图冻结记录')
        return json(response, snapshot)
      }
      const exportRoute = pathname.match(/^\/api\/export\/(R\d+)\/(proof\.html|roster\.csv|manifest\.json|supplier-check\.html)$/)
      const supplierRoute = pathname.match(/^\/api\/supplier\/(R\d+)\/([\w.-]+)$/)
      if (method === 'GET' && (exportRoute || supplierRoute)) {
        const [, version, name] = exportRoute ?? supplierRoute
        const snapshot = state.snapshots[version]
        if (!snapshot || (supplierRoute ? snapshot.kind !== 'four-view' : snapshot.kind)) throw error(404, '该版本没有可下载的供应商文件')
        if (name === 'supplier-check.html') {
          const [page, script] = await Promise.all(['supplier-check.html', 'supplier-check.js'].map(name =>
            readFile(new URL('./web/' + name, import.meta.url), 'utf8')))
          response.setHeader('Content-Type', 'text/html; charset=utf-8')
          response.setHeader('Content-Disposition', 'attachment; filename="supplier-check.html"')
          return response.end(page.replace('/* inline verifier */', () => script))
        }
        if (supplierRoute) {
          if (!Object.hasOwn(supplierTypes, name)) throw error(404, '没有此交付文件')
          const bytes = await supplierFile(snapshot, name, origin)
          response.setHeader('Content-Type', supplierTypes[name])
          response.setHeader('Content-Disposition', 'attachment; filename="' + snapshot.projectId + '-' + version + '-' + name + '"')
          return response.end(bytes)
        }
        const file = deliveryFiles(snapshot)[exportRoute[2]]
        response.setHeader('Content-Type', file.type)
        if (exportRoute[2] !== 'proof.html' || searchParams.has('download')) {
          response.setHeader('Content-Disposition', 'attachment; filename="' + file.filename + '"')
        }
        return response.end(file.contents)
      }

      if (method !== 'POST') throw error(404, '找不到接口')
      const publish = pathname === '/api/publish-proof'
      if (publish && !scoped) throw error(403, '请从目标项目的编辑器发布')
      const body = await jsonBody(request, origin, publish ? 12 * 1024 * 1024 : 4096)
      if (pathname === '/api/preflight') {
        const { project, organization } = store.read()
        if (Object.keys(body).some(key => key !== 'revision')) throw error(400, '预检只接受项目修订号')
        if (!project.publishedProof || body.revision !== project.revision) throw error(409, '请刷新并检查当前已发布稿')
        const frozenProof = store.read().snapshots[versionOf(project.revision)]
        if (frozenProof?.kind === 'four-view') return json(response, frozenProof.inspection)
        if (checking.has(store)) throw error(409, '该项目正在预检，请稍后刷新')
        checking.set(store, true)
        try {
          store.update(draft => { delete draft.inspection })
          let result
          try {
            result = await inspect(project, origin)
            result.conclusion = result.issues.length ? '画布预检有阻断' : '通过本机四视图画布预检'
          }
          catch (cause) { result = { error: cause.message || '执行器未返回结果' } }
          const report = store.update(draft => {
            if (draft.project.revision !== project.revision) throw error(409, '检查期间项目已修改，请重新预检')
            draft.inspection = { ...result, rules, organizationId: organization.id, projectId: project.id,
              revision: project.revision, checkedAt: new Date().toISOString(),
              criteria: '600 × 550 画布；固定四个矩形印区；公共视图和逐人背印；墨迹越界与叠印均阻断' }
            return draft.inspection
          })
          return json(response, report)
        } finally { checking.delete(store) }
      }
      if (pathname === '/api/unlock') {
        if (alipay) {
          try {
            if (!unlockers.has(store)) unlockers.set(store, alipayUnlock(store, alipay, () => origin))
            return json(response, await unlockers.get(store)())
          } catch (cause) {
            throw error(502, cause.message)
          }
        }
        if (payment) {
          try {
            if (!unlockers.has(store)) unlockers.set(store, sandboxUnlock(store, payment))
            return json(response, await unlockers.get(store)())
          } catch (cause) {
            throw error(502, cause.message)
          }
        }
        store.update(draft => { draft.payment.unlocked = true })
        return json(response, { unlocked: true })
      }

      if (!publish && !['/api/edit', '/api/design', '/api/freeze'].includes(pathname)) throw error(404, '找不到接口')
      const result = store.update(draft => {
        const { project } = draft
        if (body.revision !== project.revision) throw error(409, '项目已有人修改，请刷新后再提交')
        if (publish) {
          let proof
          try { proof = publication(body.design, body.bindings) }
          catch (cause) { throw error(400, cause.message) }
          if (!isDeepStrictEqual(proof, project.publishedProof)) {
            const before = project.designVersion
            for (const member of project.members) {
              if (!member.confirmedValues && status(project, member) === '已确认') {
                member.confirmedValues = printValues(project, member)
              }
            }
            project.publishedProof = proof
            project.designVersion++
            project.revision++
            draft.history ??= []
            draft.history.push({ revision: project.revision, at: new Date().toISOString(),
              changes: [{ field: 'proof', before, after: project.designVersion }],
              affectedIds: project.members.map(m => m.id) })
          }
          return { revision: project.revision }
        }
        if (pathname === '/api/freeze') {
          if (project.publishedProof) return freezeFourViews(draft)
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
        const design = pathname === '/api/design'
        const member = design ? null : project.members.find(person => person.id === body.id)
        if (design) {
          if (project.publishedProof) throw error(409, '请在四视图编辑器修改并发布公共设计')
          if (!['indigo','gray'].includes(body.color) || (body.badge !== undefined &&
              (typeof body.badge !== 'string' || !Object.hasOwn(badgeLabels,body.badge)))) throw error(400,'未知公共设计')
        } else {
          if (!member || typeof body.nickname !== 'string' || body.nickname.length > 40 ||
            /[\r\n\t]/.test(body.nickname) || typeof body.number !== 'string' ||
            body.number.length > 2 || !sizes.includes(body.size)) {
            throw error(400, '请检查昵称、号码或尺码')
          }
        }
        const change = planChange(project, design ? 'design' : 'member', body)
        if (change.changes.length) {
          for (const m of project.members) {
            if (!m.confirmedValues && status(project, m) === '已确认') m.confirmedValues = printValues(project, m)
          }
          if (design) {
            project.color = body.color
            project.badge = body.badge ?? project.badge ?? 'none'
            project.designVersion++
          } else {
            reviseMember(member, body.nickname, body.number, body.size)
            delete member.confirmedAt
          }
          project.revision++
          draft.history ??= []
          draft.history.push({ revision: project.revision, at: new Date().toISOString(), ...change })
        }
        return projectView(draft, price)
      })
      return json(response, pathname === '/api/freeze' ? result : { ...result, mode })
    } catch (cause) {
      if (!response.headersSent) json(response, { error: cause.statusCode ? cause.message : '服务暂时无法完成请求',
        ...(cause.blockers && { blockers: cause.blockers }) }, cause.statusCode ?? 500)
      else response.end()
    }
  }
  const server = createServer((request, response) => {
    return handleRequest(request, response, 'http://127.0.0.1:' + server.address().port)
  })

  return { server, handleRequest, organizerPath: '/organizer/' + registry.primary.read().ownerToken }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const isCloud = Boolean(
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.RAILWAY_PUBLIC_DOMAIN ||
    process.env.HOST === '0.0.0.0' ||
    process.env.TEAMPROOF_PUBLIC_MODE === '1'
  )
  const bindHost = process.env.HOST || (isCloud ? '0.0.0.0' : '127.0.0.1')

  const alipayAppId = process.env.ALIPAY_APP_ID || process.env.TEAMPROOF_ALIPAY_APP_ID
  const alipayPrivateKey = process.env.ALIPAY_PRIVATE_KEY || process.env.TEAMPROOF_ALIPAY_PRIVATE_KEY
  if (Boolean(alipayAppId) !== Boolean(alipayPrivateKey)) {
    throw new Error('支付宝直连需要同时配置 ALIPAY_APP_ID 与 ALIPAY_PRIVATE_KEY')
  }
  const alipay = alipayAppId ? createAlipayPayment({
    appId: alipayAppId,
    privateKey: alipayPrivateKey,
    publicKey: process.env.ALIPAY_PUBLIC_KEY || process.env.TEAMPROOF_ALIPAY_PUBLIC_KEY || '',
    gateway: process.env.ALIPAY_GATEWAY || 'https://openapi.alipay.com/gateway.do',
    amount: process.env.TEAMPROOF_PRICE || '19.90'
  }) : null

  const liveWatchaKey = process.env.TEAMPROOF_WATCHA_KEY
  const liveWatchaEnt = process.env.TEAMPROOF_WATCHA_ENTITLEMENT_ID
  if (Boolean(liveWatchaKey) !== Boolean(liveWatchaEnt)) {
    throw new Error('爱猹收正式环境需要同时配置 TEAMPROOF_WATCHA_KEY 与 TEAMPROOF_WATCHA_ENTITLEMENT_ID')
  }

  const sandboxKey = process.env.TEAMPROOF_WATCHA_SANDBOX_KEY
  const sandboxEnt = process.env.TEAMPROOF_WATCHA_SANDBOX_ENTITLEMENT_ID
  if (Boolean(sandboxKey) !== Boolean(sandboxEnt)) {
    throw new Error('爱猹收沙箱需要同时配置服务端 Key 与权益 ID')
  }

  const payment = !alipay && (liveWatchaKey || sandboxKey)
    ? createSandboxPayment({ key: liveWatchaKey || sandboxKey, entitlementId: liveWatchaEnt || sandboxEnt })
    : null
  const paymentMode = alipay ? 'live' : (liveWatchaKey ? 'live' : (sandboxKey ? 'sandbox' : 'simulation'))
  const file = paymentMode === 'live' ? 'live.json' : (payment ? 'sandbox.json' : 'simulation.json')
  const dataFile = resolve(process.env.TEAMPROOF_DATA_DIR || '.teamproof', file)

  const { server, organizerPath } = createTeamProofServer({
    dataFile,
    payment,
    paymentMode,
    alipay,
    publicHost: isCloud
  })
  server.listen(Number(process.env.PORT ?? 3000), bindHost, () => {
    const port = server.address().port
    const publicOrigin = process.env.RAILWAY_PUBLIC_DOMAIN
      ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN
      : 'http://' + (isCloud ? 'localhost' : '127.0.0.1') + ':' + port
    console.log('队样组织者入口 ' + (isCloud ? publicOrigin : 'http://127.0.0.1:' + port) + organizerPath)
    console.log(
      paymentMode === 'live'
        ? '支付模式：支付宝 AI 付正式收款'
        : (paymentMode === 'sandbox' ? '支付模式：爱猹收沙箱' : '支付模式：本地模拟，无真实扣款')
    )
  })
}
