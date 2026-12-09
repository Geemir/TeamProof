export function parsePublicOrigin(value) {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password &&
        url.pathname === '/' && url.href === url.origin + '/') return url.origin
  } catch {
    // The same message applies to malformed URLs and unsupported origins.
  }
  throw Error('TEAMPROOF_PUBLIC_ORIGIN 须为不含路径、参数或凭证的 HTTPS 地址')
}
