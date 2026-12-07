import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { provisionOrganization } from '../src/organizations.js'

try {
  const [name, rosterPath] = process.argv.slice(2)
  if (!name || !rosterPath) throw Error('用法：npm run create-org -- "组织名称" "名单.csv"')
  const sandbox = Boolean(process.env.TEAMPROOF_WATCHA_SANDBOX_KEY)
  if (sandbox !== Boolean(process.env.TEAMPROOF_WATCHA_SANDBOX_ENTITLEMENT_ID))
    throw Error('请同时配置沙箱 Key 和权益 ID')
  const file = resolve(
    process.env.TEAMPROOF_DATA_DIR || '.teamproof',
    sandbox ? 'sandbox.json' : 'simulation.json',
  )
  const org = provisionOrganization(file, name, readFileSync(rosterPath, 'utf8'))
  console.log('请启动或重启本机服务，然后用此组织的专属入口打开项目：')
  console.log('http://127.0.0.1:' + (process.env.PORT || 3000) + org.organizerPath)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
