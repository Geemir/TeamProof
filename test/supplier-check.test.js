import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { selectionHandler } from '../web/supplier-check.js'

function sample(version = 'R02') {
  const id = 'TP-DEMO-01'
  const files = ['proof.html', 'roster.csv'].map((suffix, index) =>
    new File([index ? '\uFEFF"昵称"\r\n' : '<p>校对稿</p>'], id + '-' + version + '-' + suffix))
  return Promise.all(files.map(async file => ({
    filename: file.name,
    sha256: createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex')
  }))).then(entries => ({ manifest: { id, version, files: entries }, files }))
}

const json = manifest => new File([JSON.stringify(manifest)], 'manifest.json')
async function afterSuccess() {
  const states = []
  const check = selectionHandler(state => states.push(state))
  const { manifest, files } = await sample()
  await check([json(manifest), ...files])
  assert.deepEqual(states.at(-1).rows.map(row => row.status), ['与所选清单一致', '与所选清单一致'])
  return { states, check, manifest, files }
}

for (const [name, change] of [
  ['坏 JSON', () => new File(['{'], 'manifest.json')],
  ['空数组', m => json({ ...m, files: [] })],
  ['只有一项', m => json({ ...m, files: m.files.slice(1) })],
  ['重复条目', m => json({ ...m, files: [m.files[0], m.files[0]] })],
  ['非法摘要', m => json({ ...m, files: [m.files[0], { ...m.files[1], sha256: 'Z'.repeat(64) }] })],
  ['空项目编号', m => json({ ...m, id: ' ' })],
  ['缺少版本', m => json({ ...m, version: null })],
  ['跨版本文件名', m => json({ ...m, version: 'R01' })]
]) {
  test('成功后重选清单：' + name, async () => {
    const { states, check, manifest, files } = await afterSuccess()
    await check([change(manifest), ...files])
    assert.deepEqual(Object.keys(states.at(-1)), ['message'])
    assert.match(states.at(-1).message, /^清单错误/)
  })
}

test('成功后漏选 CSV 列出完整文件名', async () => {
  const { states, check, manifest, files } = await afterSuccess()
  await check([json(manifest), files[0]])
  assert.deepEqual(states.at(-1).rows, [
    { filename: files[0].name, status: '与所选清单一致' },
    { filename: 'TP-DEMO-01-R02-roster.csv', status: '缺少文件' }
  ])
})

test('成功后选入两个同名 CSV 要求重选', async () => {
  const { states, check, manifest, files } = await afterSuccess()
  await check([json(manifest), ...files, new File(['旧名单'], files[1].name)])
  assert.deepEqual(states.at(-1), { message: '文件重名：TP-DEMO-01-R02-roster.csv。请重新选择。' })
})

test('重选完整 R01 包后显示所选版本，较慢的旧读取不能覆盖结果', async () => {
  const { states, check, manifest, files } = await afterSuccess()
  let finish
  const pending = check([{ name: 'slow.json', text: () => new Promise(resolve => { finish = resolve }) }, ...files])
  assert.deepEqual(states.at(-1), { message: '正在核对…' })
  const old = await sample('R01')
  await check([json(old.manifest), ...old.files])
  finish(JSON.stringify(manifest))
  await pending
  assert.equal(states.at(-1).version, 'R01')
  assert.deepEqual(states.at(-1).rows.map(row => row.status), ['与所选清单一致', '与所选清单一致'])
})

test('四视图包按四个实际字节串核验，旧 CSV、缺件、重名、未知格式和切回旧版', async () => {
  const { states, check, manifest: legacy, files: oldFiles } = await afterSuccess()
  const files = ['proof.pdf','proof.svg','roster.csv','instructions.txt'].map((suffix,i) =>
    new File([Uint8Array.of(0,255,i)], 'TP-DEMO-01-R03-' + suffix))
  const manifest = { format: 'teamproof-four-view-v1', id: 'TP-DEMO-01', version: 'R03', files: [] }
  for (const f of files) manifest.files.push({ filename: f.name,
    sha256: createHash('sha256').update(Buffer.from(await f.arrayBuffer())).digest('hex') })
  await check([json(manifest), ...files])
  assert.deepEqual(states.at(-1).rows.map(r => r.status), Array(4).fill('与所选清单一致'))
  const replaced = new File([oldFiles[1]], files[2].name)
  await check([json(manifest), files[0], files[1], replaced, files[3]])
  assert.deepEqual(states.at(-1).rows.filter(r => r.status === '与所选清单不一致').map(r => r.filename), [replaced.name])
  await check([json(manifest), ...files.slice(1)])
  assert.deepEqual(states.at(-1).rows[0], { filename: files[0].name, status: '缺少文件' })
  await check([json(manifest), ...files, replaced])
  assert.match(states.at(-1).message, /文件重名/)
  await check([json({ ...manifest, format: 'other' }), ...files])
  assert.match(states.at(-1).message, /未知样包格式/)
  await check([json(legacy), ...oldFiles])
  assert.deepEqual(states.at(-1).rows.map(r => r.status), Array(2).fill('与所选清单一致'))
})
