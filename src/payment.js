const watchaBase = 'https://pay.watcha.cn'
const insufficientQuota = Symbol('insufficient_quota')

const validQuota = entitlement => entitlement?.type === 'quota' &&
  Number.isInteger(entitlement.remaining) && entitlement.remaining >= 0

export function watchaPurchaseUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const web = url.protocol === 'https:' && !url.username && !url.password &&
      ['pay.watcha.cn', 'watchapay.com', 'openapi.alipay.com', 'mclient.alipay.com'].includes(url.hostname)
    const app = url.protocol === 'alipays:' && url.hostname === 'platformapi' && url.pathname === '/startapp'
    return web || app ? url.href : null
  } catch {
    return null
  }
}

export function paymentSettings(env) {
  const sandbox = {
    key: env.TEAMPROOF_WATCHA_SANDBOX_KEY,
    entitlementId: env.TEAMPROOF_WATCHA_SANDBOX_ENTITLEMENT_ID
  }
  const live = {
    key: env.TEAMPROOF_WATCHA_LIVE_KEY,
    entitlementId: env.TEAMPROOF_WATCHA_LIVE_ENTITLEMENT_ID
  }
  const hasSandbox = Boolean(sandbox.key || sandbox.entitlementId)
  const hasLive = Boolean(live.key || live.entitlementId)
  if (hasSandbox && hasLive) throw Error('爱猹收沙箱与正式配置须在不同服务实例使用')

  if (!hasSandbox && !hasLive) return { mode: 'simulation', filename: 'simulation.json', credentials: null }
  const credentials = hasLive ? live : sandbox
  if (!credentials.key || !credentials.entitlementId) throw Error('请同时配置同一环境的爱猹收 Key 和权益 ID')
  return { mode: hasLive ? 'live' : 'sandbox', filename: hasLive ? 'live.json' : 'sandbox.json', credentials }
}

export function createWatchaPayment({ key, entitlementId, fetcher = fetch }) {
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
      if (operation === 'consume' && response.status === 409 && payload?.error?.code === 'insufficient_quota') {
        return insufficientQuota
      }
    } catch {
      throw new Error('爱猹收请求暂时无法确认，请稍后重试')
    }
    throw new Error('爱猹收未返回有效结果，请检查爱猹收配置')
  }

  return {
    async access(userId) {
      const result = await call('access', { user_id: userId })
      if (!result || !validQuota(result.entitlement) ||
        !['granted', 'purchase_required', 'unavailable'].includes(result.access) ||
        (result.access === 'unavailable' && result.reason?.code !== 'purchasing_suspended')) {
        throw new Error('爱猹收未返回可核验的额度，请检查商品类型')
      }
      return {
        remaining: result.entitlement.remaining,
        purchaseUrl: result.access === 'unavailable' ? null : watchaPurchaseUrl(result.purchase?.url)
      }
    },
    async consume(userId, projectId) {
      const result = await call('consume', {
        user_id: userId,
        amount: 1,
        idempotency_key: 'teamproof:' + userId + ':' + projectId
      })
      if (result === insufficientQuota) return false
      if (result?.consumed !== 1 || !validQuota(result.entitlement)) {
        throw new Error('暂时无法确认核销结果，请用原订单重试')
      }
      return true
    }
  }
}

export const createSandboxPayment = createWatchaPayment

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
    if (consumed) return { unlocked: true }
    const { purchaseUrl } = await payment.access(state.ownerId)
    return { unlocked: false, purchaseUrl }
  }

  return () => {
    inFlight ??= resolve().finally(() => { inFlight = undefined })
    return inFlight
  }
}
