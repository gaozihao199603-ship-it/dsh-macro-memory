import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'probe-admin-frac-'))
const ws = mkdtempSync(join(tmpdir(), 'probe-admin-frac-ws-'))
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ dataDir: join(home, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const exec = { cwd: ws, agentId: 'tester', sessionId: 's1' }
let pass = 0
let fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) { pass += 1; console.log('PASS', name) } else { fail += 1; console.log('FAIL', name, extra) }
}

await eng.call('memory_remember', { content: '庚一：hubs 小数探针的占位记忆', project: 'probeAdminFrac', keywords: ['hubs', '小数', '探针', '整数', '零头', '参数', '记忆', '占位'], importance: 2 }, exec)
const run = (args) => eng.call('memory_admin', { action: 'stats', ...args }, exec).then((r) => String(r?.text ?? ''))

const frac = await run({ hubs: 2.6 })
ok(/只能是整数/.test(frac), 'P115a hubs 给 2.6 要说只能是整数', frac.slice(-200))
ok(/零头不算/.test(frac), 'P115b 并说清零头不算', frac.slice(-200))
const whole = await run({ hubs: 3 })
ok(!/只能是整数/.test(whole), 'P115c hubs 给整数不许多话', whole.slice(-160))

eng.close()
try { rmSync(home, { recursive: true, force: true }) } catch {}
try { rmSync(ws, { recursive: true, force: true }) } catch {}
console.log(fail === 0 ? `ALL PASS — ${pass} passed` : `${fail} failed — ${pass} passed`)
process.exit(fail === 0 ? 0 : 1)

