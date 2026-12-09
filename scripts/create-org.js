import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { provisionOrganization } from '../src/organizations.js'
import { paymentSettings } from '../src/payment.js'
import { parsePublicOrigin } from '../src/deployment.js'

try {
  const [name, rosterPath] = process.argv.slice(2)
  if (!name || !rosterPath) throw Error('用法：npm run create-org -- "组织名称" "名单.csv"')
  const { filename } = paymentSettings(process.env)
  const origin = parsePublicOrigin(process.env.TEAMPROOF_PUBLIC_ORIGIN) ??
    'http://127.0.0.1:' + (process.env.PORT || 3000)
  const file = resolve(process.env.TEAMPROOF_DATA_DIR || '.teamproof', filename)
  const org = provisionOrganization(file, name, readFileSync(rosterPath, 'utf8'))
  console.log('请启动或重启本机服务，然后用此组织的专属入口打开项目：')
  console.log(origin + org.organizerPath)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
