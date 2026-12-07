import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { sampleProject } from './proof.js'

export const newToken = () => randomBytes(24).toString('base64url')

export function openProjectStore(file) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })

  function write(value) {
    const temporary = file + '.tmp'
    writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 })
    renameSync(temporary, file)
  }

  if (!existsSync(file)) {
    const project = sampleProject()
    write({
      ownerToken: newToken(),
      ownerId: randomUUID(),
      memberTokens: Object.fromEntries(project.members.map(member => [member.id, newToken()])),
      project,
      payment: { pending: false, unlocked: false },
      snapshots: {}
    })
  }

  let state = JSON.parse(readFileSync(file, 'utf8'))
  return {
    read: () => state,
    update(edit) {
      const next = structuredClone(state)
      const result = edit(next)
      write(next)
      state = next
      return result
    }
  }
}
