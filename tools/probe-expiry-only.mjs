// [local-patch 2026-12-13 P150] 只给到期提示（--expires / expires_hint）时，回执以前先说
// 「这次什么都没改：一个能写进库的字段都没有（只给了 id）」，紧跟着又说「⏳ 记下到期时间」——
// 两句话互相打脸，CLI 还退 2 让脚本以为没写。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { at, root } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'p150-home-'))
const ws = mkdtempSync(join(tmpdir(), 'p150-ws-'))
process.env.DSH_HOME = home
process.env.MACRO_MEMORY_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const exec = { cwd: ws, agentId: 'A', sessionId: 'p150' }
const text = (r) => String(r?.text ?? r ?? '')
const call = async (name, args, where = exec) => text(await eng.call(name, args, where))
const results = []
const ok = (cond, name, extra = '') => results.push({ cond: Boolean(cond), name, extra })

const wrote = await call('memory_remember', {
  content: 'P150 甲：到期提醒是另存的，不许说成什么都没改',
  project: 'expiry150',
  importance: 2,
  keywords: ['p150', 'expiry'],
})
const id = /id=([0-9a-z-]+)/.exec(wrote)?.[1] ?? ''
ok(id !== '', 'P150 前置：写到一条记忆并拿到 id', wrote.slice(0, 160))

const cli = spawnSync(
  process.execPath,
  [join(root, 'bin', 'macro-memory.mjs'), 'update', id, '--cwd', ws, '--home-dir', home, '--expires', '2026-12-20'],
  { encoding: 'utf8', env: { ...process.env, DSH_HOME: home, MACRO_MEMORY_HOME: home }, timeout: 60000 },
)
const cliOut = `${cli.stdout ?? ''}${cli.stderr ?? ''}`
ok(cli.status === 0, 'P150a 只改到期提示要退 0（确实写了东西）', `status=${cli.status} ${cliOut.slice(0, 200)}`)
ok(!cliOut.includes('什么都没改') && !cliOut.includes('只给了 id'), 'P150b 不许说成什么都没改 / 只给了 id', cliOut.slice(0, 240))
ok(cliOut.includes('到期提醒') && cliOut.includes('另存') && cliOut.includes('记下到期时间'), 'P150c 要说清到期账另存了、并且记下了', cliOut.slice(0, 240))

const tool = await call('memory_update', { id, expires_hint: '2026-12-22' })
ok(!tool.includes('这次什么都没改') && tool.includes('记下到期时间'), 'P150d 工具面同样不许自相矛盾', tool.slice(0, 240))

const status = await call('memory_update', { id, status: 'archived' })
ok(status.includes('已更新') && !status.includes('到期提醒不在这张表里'), 'P150e 真改状态照旧说「已更新」（正对照）', status.slice(0, 200))

const read = await call('memory_read', { id })
ok(read.includes('2026-12-22'), 'P150f 到期时间真的落到那条记忆上', read.slice(0, 200))

const failed = results.filter((one) => !one.cond)
for (const one of results) console.log(`${one.cond ? 'PASS' : 'FAIL'} ${one.name}${one.cond || one.extra === '' ? '' : `  <-- ${one.extra}`}`)
if (failed.length > 0) {
  console.log(`\nFAILURES: ${failed.length}`)
  process.exit(1)
}
console.log(`\nALL PASS — ${results.length} passed`)
