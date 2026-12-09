import { createSign, createVerify, randomBytes } from 'node:crypto'

const watchaBase = 'https://pay.watcha.cn'

export function watchaPurchaseUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const host = url.hostname
    const allowedHost =
      ['pay.watcha.cn', 'watchapay.com', 'openapi.alipay.com', 'mclient.alipay.com',
        'openapi-sandbox.dl.alipaydev.com', 'aipay.alipay.com', 'qr.alipay.com', 'render.alipay.com'].includes(host) ||
      host.endsWith('.watcha.cn') ||
      host.endsWith('.alipay.com')
    const web = url.protocol === 'https:' && !url.username && !url.password && allowedHost
    const app = url.protocol === 'alipays:' && host === 'platformapi' && url.pathname === '/startapp'
    return web || app ? url.href : null
  } catch {
    return null
  }
}

export function createSandboxPayment({ key, entitlementId, fetcher = fetch }) {
  async function call(operation, values) {
    let response
    try {
      response = await fetcher(watchaBase + '/v1/entitlements/' + operation, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ entitlement_id: entitlementId, ...values }),
        signal: AbortSignal.timeout(8000)
      })
      const payload = await response.json()
      if (response.ok) return payload
      if (response.status === 409 && payload?.error?.code === 'insufficient_quota') return null
    } catch {
      throw new Error('爱猹收请求暂时无法确认，请稍后重试')
    }
    throw new Error('爱猹收未返回有效结果，请检查配置')
  }

  return {
    async access(userId) {
      const result = await call('access', { user_id: userId })
      if (!result || result.entitlement?.type !== 'quota' ||
        !['granted', 'purchase_required', 'unavailable'].includes(result.access) ||
        !Number.isInteger(result.entitlement.remaining) || result.entitlement.remaining < 0 ||
        (result.access === 'unavailable' && result.reason?.code !== 'purchasing_suspended')) {
        throw new Error('未返回可核验的额度，请检查商品类型')
      }
      return { remaining: result.entitlement.remaining, purchaseUrl: watchaPurchaseUrl(result.purchase?.url) }
    },
    async consume(userId, projectId) {
      const result = await call('consume', {
        user_id: userId,
        amount: 1,
        idempotency_key: 'teamproof:' + userId + ':' + projectId
      })
      if (result === null) return false
      if (result.consumed !== 1) throw new Error('暂时无法确认核销结果，请用原订单重试')
      return true
    }
  }
}

export function sandboxUnlock(store, payment) {
  let inFlight

  async function resolve() {
    const state = store.read()
    if (state.payment.unlocked) return { unlocked: true }
    if (!state.payment.pending) {
      const access = await payment.access(state.ownerId)
      if (access.remaining < 1) return { unlocked: false, purchaseUrl: access.purchaseUrl }
      store.update(draft => { draft.payment.pending = true })
    }
    const consumed = await payment.consume(state.ownerId, state.project.id)
    store.update(draft => {
      draft.payment.pending = false
      draft.payment.unlocked = consumed
    })
    return { unlocked: consumed }
  }

  return () => {
    inFlight ??= resolve().finally(() => { inFlight = undefined })
    return inFlight
  }
}

function normalizePem(raw, label) {
  const cleaned = String(raw || '').trim().replace(/\\n/g, '\n')
  if (!cleaned) return ''
  if (cleaned.includes('-----BEGIN ')) return cleaned
  const body = cleaned.replace(/\s+/g, '')
  const lines = body.match(/.{1,64}/g)?.join('\n') ?? body
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`
}

function shanghaiTimestamp() {
  return new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ')
}

function signContent(params, excludeKeys = ['sign']) {
  return Object.keys(params)
    .filter(k => !excludeKeys.includes(k) && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map(k => `${k}=${params[k]}`)
    .join('&')
}

export function signRsa2(params, privateKeyPem) {
  const signer = createSign('RSA-SHA256')
  signer.update(signContent(params, ['sign']), 'utf8')
  return signer.sign(privateKeyPem, 'base64')
}

export function createAlipayPayment({
  appId,
  privateKey,
  publicKey = '',
  gateway = 'https://openapi.alipay.com/gateway.do',
  amount = '19.90',
  subject = '队样 TeamProof 团服校对项目解锁',
  fetcher = fetch
}) {
  const privatePem = normalizePem(privateKey, 'PRIVATE KEY')
  const publicPem = normalizePem(publicKey, 'PUBLIC KEY')
  const normalizedAmount = Number.isFinite(Number(amount)) && Number(amount) > 0
    ? Number(amount).toFixed(2)
    : '19.90'

  function baseParams(method, bizContent, extra = {}) {
    return {
      app_id: appId,
      method,
      format: 'JSON',
      charset: 'utf-8',
      sign_type: 'RSA2',
      timestamp: shanghaiTimestamp(),
      version: '1.0',
      ...extra,
      biz_content: JSON.stringify(bizContent)
    }
  }

  return {
    amount: normalizedAmount,
    hasPublicKey: Boolean(publicPem),

    buildCheckoutUrl(outTradeNo, returnUrl, notifyUrl) {
      const params = baseParams('alipay.trade.page.pay', {
        out_trade_no: outTradeNo,
        product_code: 'FAST_INSTANT_TRADE_PAY',
        total_amount: normalizedAmount,
        subject
      }, {
        return_url: returnUrl,
        ...(notifyUrl ? { notify_url: notifyUrl } : {})
      })
      params.sign = signRsa2(params, privatePem)
      const url = new URL(gateway)
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
      }
      return url.href
    },

    async queryOrder(outTradeNo) {
      const params = baseParams('alipay.trade.query', { out_trade_no: outTradeNo })
      params.sign = signRsa2(params, privatePem)
      let payload
      try {
        const response = await fetcher(gateway + '?charset=utf-8', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
          body: new URLSearchParams(params).toString(),
          signal: AbortSignal.timeout(8000)
        })
        payload = await response.json()
      } catch {
        throw new Error('支付宝订单查询暂时超时，请稍后重试')
      }
      const res = payload?.alipay_trade_query_response
      if (!res) throw new Error('支付宝未返回有效的订单查询结果')
      if (res.code === '40004' && res.sub_code === 'ACQ.TRADE_NOT_EXIST') {
        return { paid: false, tradeNo: null, tradeStatus: null }
      }
      if (res.code !== '10000') {
        throw new Error(res.sub_msg || res.msg || '支付宝查单失败，请检查应用密钥配置')
      }
      const paid = ['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(res.trade_status)
      return { paid, tradeNo: res.trade_no || null, tradeStatus: res.trade_status || null }
    },

    verifyNotify(params) {
      if (!publicPem) return false
      if (!params?.sign) return false
      try {
        const verifier = createVerify('RSA-SHA256')
        verifier.update(signContent(params, ['sign', 'sign_type']), 'utf8')
        return verifier.verify(publicPem, String(params.sign), 'base64')
      } catch {
        return false
      }
    }
  }
}

export function alipayUnlock(store, alipay, resolveOrigin) {
  let inFlight

  async function run() {
    const state = store.read()
    if (state.payment.unlocked) {
      return { unlocked: true, tradeNo: state.payment.tradeNo ?? null }
    }
    let outTradeNo = state.payment.outTradeNo
    if (!outTradeNo) {
      outTradeNo = 'TP' + Date.now() + randomBytes(4).toString('hex').toUpperCase()
      store.update(draft => {
        draft.payment.outTradeNo ??= outTradeNo
        outTradeNo = draft.payment.outTradeNo
      })
    }
    const query = await alipay.queryOrder(outTradeNo)
    if (query.paid) {
      store.update(draft => {
        draft.payment.pending = false
        draft.payment.unlocked = true
        if (query.tradeNo) draft.payment.tradeNo = query.tradeNo
      })
      return { unlocked: true, tradeNo: query.tradeNo ?? null }
    }
    const base = typeof resolveOrigin === 'function' ? resolveOrigin() : resolveOrigin
    const purchaseUrl = alipay.buildCheckoutUrl(
      outTradeNo,
      base + '/?paid=1',
      base + '/api/alipay/notify'
    )
    return { unlocked: false, outTradeNo, purchaseUrl }
  }

  return () => {
    inFlight ??= run().finally(() => { inFlight = undefined })
    return inFlight
  }
}
