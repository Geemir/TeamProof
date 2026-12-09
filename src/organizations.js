import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { openProjectStore } from './store.js'
import { readRoster } from './preflight.js'
import { sampleProject, sizes } from './proof.js'

export function provisionOrganization(dataFile, name, csv) {
  if (!name?.trim() || name.length > 80) throw Error('请填写 1–80 字的组织名称')
  const rows = readRoster(csv)
  const project = sampleProject()
  project.id = 'TP-' + randomUUID()
  project.name = name.trim()
  project.members = rows.map((r) => {
    if (
      !sizes.includes(r.size) ||
      r.nickname.length > 40 ||
      r.number.length > 2 ||
      /[\r\n\t]/.test(r.nickname)
    )
      throw Error('请核对昵称、号码和 size 尺码列')
    return {
      id: randomUUID(),
      nickname: r.nickname,
      number: r.number,
      size: r.size,
      version: 1,
      approval: null,
    }
  })
  const file = join(dataFile + '.orgs', project.id + '.json')
  const store = openProjectStore(file, project)
  return { organizerPath: '/organizer/' + store.read().ownerToken }
}

export function organizationStores(dataFile) {
  const primary = openProjectStore(dataFile)
  const directory = dataFile + '.orgs'
  const files = existsSync(directory)
    ? readdirSync(directory).filter((name) => /^TP-[\da-f-]+\.json$/i.test(name))
    : []
  const stores = [primary, ...files.map((file) => openProjectStore(join(directory, file)))]
  const owners = new Map(),
    members = new Map()
  const tokenKey = (token) => createHash('sha256').update(token).digest('hex')
  function register(store) {
    const state = store.read()
    owners.set(tokenKey(state.ownerToken), store)
    for (const [id, token] of Object.entries(state.memberTokens))
      members.set(tokenKey(token), { store, id })
  }
  for (const store of stores) register(store)

  let demoCount = stores.filter(store => store.read().project.demo).length
  return {
    primary,
    createDemo() {
      if (demoCount >= 40) return null
      const project = { ...sampleProject(), id: 'TP-' + randomUUID(), demo: true }
      const store = openProjectStore(join(directory, project.id + '.json'), project)
      register(store)
      demoCount++
      return store
    },
    owner: (token) => token && owners.get(tokenKey(token)),
    member: (token) => members.get(tokenKey(token)),
  }
}
