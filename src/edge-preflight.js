import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

async function pageSocket(profile, url, signal) {
  while (!signal.aborted) {
    try {
      const port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0].trim()
      if (/^\d+$/.test(port)) {
        const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal })).json()
        const target = targets.find(item => item.type === 'page' && item.url === url)
        if (target) return new WebSocket(target.webSocketDebuggerUrl)
      }
    } catch { /* The private profile and its debugging endpoint are still starting. */ }
    await delay(100, undefined, { signal })
  }
  signal.throwIfAborted()
}

export function installedEdge() {
  const candidates = process.platform === 'darwin'
    ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    : [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
      .filter(Boolean).map(dir => join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
  return candidates.find(existsSync)
}

export async function withEdgePage(origin, run, { executable = installedEdge(), timeout = 45000 } = {}) {
  if (!executable || !existsSync(executable)) throw Error('找不到桌面版 Edge')
  const profile = await mkdtemp(join(tmpdir(), 'teamproof-canvas-'))
  const url = origin + '/canvas-check'
  const child = spawn(executable, ['--headless', '--no-first-run', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, url], { windowsHide: true, stdio: 'ignore' })
  const stopped = new AbortController()
  const closed = new Promise(resolve => child.once('close', () => { stopped.abort(); resolve() }))
  child.once('error', () => stopped.abort())
  const deadline = AbortSignal.timeout(timeout)
  const signal = AbortSignal.any([deadline, stopped.signal])
  let socket, sequence = 0
  async function command(method, params = {}) {
    const id = ++sequence
    const reply = once(socket, 'message', { signal })
    socket.send(JSON.stringify({ id, method, params }))
    const [message] = await reply
    const packet = JSON.parse(message.data)
    // No event domains are enabled on this dedicated page session.
    if (packet.id !== id) throw Error('Edge 返回了意外的调试响应')
    if (packet.error) throw Error('Edge 无法执行画布检查')
    return packet.result
  }
  try {
    socket = await pageSocket(profile, url, signal)
    await once(socket, 'open', { signal })
    const { product } = await command('Browser.getVersion')
    if (!/^Edg\/\d+\.\d+\.\d+\.\d+$/.test(product)) throw Error('无法识别 Edge 版本')
    while (true) {
      const page = await command('Runtime.evaluate', { expression: 'location.href + "|" + document.title' })
      if (page.result.value === url + '|画布预检') break
      await delay(50, undefined, { signal })
    }
    return await run(command, product.replace('Edg/', 'Edge '))
  } catch (cause) {
    if (deadline.aborted) throw Error('Edge 检查超时')
    if (stopped.signal.aborted) throw Error('Edge 执行器未启动或提前退出')
    throw cause
  } finally {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ id: ++sequence, method: 'Browser.close' }))
      socket.close()
      await Promise.race([closed, delay(1000)])
    }
    if (!stopped.signal.aborted) child.kill()
    await closed
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

export async function runPageModule(command, url, method, input) {
  const result = await command('Runtime.evaluate', {
    expression: 'import(' + JSON.stringify(url) + ').then(module => module.' + method + '(' + JSON.stringify(input) + '))',
    awaitPromise: true, returnByValue: true
  })
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description?.split('\n')[0] ?? '页面渲染失败')
  return result.result.value
}

export function inspectInEdge(project, origin, options) {
  return withEdgePage(origin, async (command, browser) => {
    const rows = project.members.map(({ id, nickname, number }) =>
      ({ id, nickname, number, printedNickname: nickname, printedNumber: number }))
    const report = await runPageModule(command, origin + '/inspect-print.js', 'inspectPublished', { ...project.publishedProof, rows })
    if (!Array.isArray(report?.issues) || !report.areas) throw Error('没有取得完整的画布检查结果')
    return { ...report, browser }
  }, options)
}
