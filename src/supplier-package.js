import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { csvCell } from './delivery.js'
import { withEdgePage, runPageModule } from './edge-preflight.js'

export const supplierTypes = {
  'proof.pdf': 'application/pdf', 'proof.svg': 'image/svg+xml', 'roster.csv': 'text/csv; charset=utf-8',
  'instructions.txt': 'text/plain; charset=utf-8', 'manifest.json': 'application/json; charset=utf-8'
}

export function renderSupplierArt(snapshot, origin, print = command => command('Page.printToPDF', {
  preferCSSPageSize: true, displayHeaderFooter: false, printBackground: true, generateTaggedPDF: false
})) {
  return withEdgePage(origin, async command => {
    const { projectId, version, design, bindings } = snapshot
    const members = snapshot.members.map(({ nickname, number, size, quantity }) => ({ nickname, number, size, quantity }))
    const art = await runPageModule(command, origin + '/supplier-art.js', 'prepareSheets', { projectId, version, design, bindings, members })
    const pdf = await print(command)
    return { 'proof.pdf': Buffer.from(pdf.data, 'base64'), 'proof.svg': Buffer.from(art) }
  }, { timeout: 120000 })
}

async function documents(snapshot, origin, render) {
  const { projectId: id, version } = snapshot
  const files = await render(snapshot, origin)
  const rows = [['项目','冻结版本','背印昵称','背印号码','尺码','数量','确认时设计版本','确认时衣件版本','确认时间 UTC']]
  for (const m of snapshot.members) {
    const [designVersion, memberVersion] = m.confirmedVersion.split('/').slice(-2)
    rows.push([id, version, m.nickname, m.number, m.size, m.quantity, designVersion, memberVersion, m.confirmedAt])
  }
  files['roster.csv'] = Buffer.from('\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n')
  files['instructions.txt'] = Buffer.from([
    id + ' · ' + version + '　打样说明', snapshot.team + ' · ' + snapshot.garment,
    '冻结时间（UTC）' + snapshot.frozenAt, '',
    '请按逐件四视图、名单中的昵称、号码、尺码及数量报价，保留号码前导零。',
    '背部印区 240 × 160 mm 仅作询价假设。请逐尺码确认可印范围、领口距离及袖部位置。',
    '请确认面料、颜色、印制工艺、打样费用与交期，实物样衣另行确认。',
    '打开供应商核对页，一起选择清单、PDF、SVG、CSV 和本说明，核对收到的文件。', ''
  ].join('\r\n'))
  const manifest = { format: 'teamproof-four-view-v1', id, version,
    files: Object.entries(files).map(([suffix, bytes]) => ({
      filename: id + '-' + version + '-' + suffix, sha256: createHash('sha256').update(bytes).digest('hex')
    })) }
  files['manifest.json'] = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')
  return files
}

export function supplierPackages(dataFile, render = renderSupplierArt) {
  const pending = new Map()
  return async function download(snapshot, suffix, origin) {
    const scope = createHash('sha256').update(JSON.stringify([snapshot.organizationId, snapshot.projectId])).digest('hex')
    const parent = join(dataFile + '.packages', scope)
    const directory = join(parent, snapshot.version)
    const file = join(directory, suffix)
    try { return await readFile(file) } catch (error) { if (error.code !== 'ENOENT') throw error }
    async function publish() {
      await mkdir(parent, { recursive: true })
      const stage = await mkdtemp(join(parent, '.building-'))
      try {
        const content = await documents(snapshot, origin, render)
        for (const name of Object.keys(supplierTypes)) await writeFile(join(stage, name), content[name])
        try { await rename(stage, directory) } catch (error) {
          // A concurrent process may have published the complete directory first.
          if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error
          await readFile(join(directory, 'manifest.json'))
        }
      } finally { await rm(stage, { recursive: true, force: true }) }
    }
    if (!pending.has(directory)) pending.set(directory, publish().finally(() => pending.delete(directory)))
    await pending.get(directory)
    return readFile(file)
  }
}
