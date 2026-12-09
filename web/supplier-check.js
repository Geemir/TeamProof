function readManifest(text) {
  let manifest
  try { manifest = JSON.parse(text) } catch { throw new Error('清单错误：无法解析 JSON。') }
  const { id, version, files } = manifest ?? {}
  if (typeof id !== 'string' || !id.trim() || typeof version !== 'string' || !version.trim()) {
    throw new Error('清单错误：请检查项目编号和冻结版本。')
  }
  if (Object.hasOwn(manifest, 'format') && manifest.format !== 'teamproof-four-view-v1') throw new Error('清单错误：未知样包格式。')
  const suffixes = manifest.format ? ['proof.pdf','proof.svg','roster.csv','instructions.txt'] : ['proof.html','roster.csv']
  const names = suffixes.map(suffix => id + '-' + version + '-' + suffix)
  if (!Array.isArray(files) || files.length !== names.length || !names.every(name => files.some(file =>
    file?.filename === name && typeof file.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(file.sha256)))) {
    throw new Error('清单错误：本版文件名、文件数量或 SHA-256 摘要无效。')
  }
  return manifest
}

async function inspect(files) {
  const manifests = files.filter(file => /\.json$/i.test(file.name))
  if (manifests.length !== 1) throw new Error('请选择一份确认清单 JSON。')
  const { id, version, files: entries } = readManifest(await manifests[0].text())
  const byName = new Map()
  for (const file of files) {
    if (byName.has(file.name)) throw new Error('文件重名：' + file.name + '。请重新选择。')
    byName.set(file.name, file)
  }
  if (!globalThis.crypto?.subtle) throw new Error('当前浏览器无法计算 SHA-256。请用 Windows 桌面版 Edge 重新打开。')
  const rows = await Promise.all(entries.map(async ({ filename, sha256 }) => {
    const file = byName.get(filename)
    if (!file) return { filename, status: '缺少文件' }
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    return { filename, status: hex === sha256.toLowerCase() ? '与所选清单一致' : '与所选清单不一致' }
  }))
  return { id, version, rows }
}

export function selectionHandler(render) {
  let sequence = 0
  return async files => {
    const current = ++sequence
    render({ message: files.length ? '正在核对…' : '' })
    if (!files.length) return
    let result
    try {
      result = await inspect(files)
    } catch (error) {
      result = { message: error.message || '无法读取文件或计算摘要，请重新选择。' }
    }
    if (current === sequence) render(result)
  }
}
