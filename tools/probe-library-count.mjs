// probe-library-count · 零命中时那句「库里有 N 条记忆」只能数你看得见的行。
// P194：以前是 db.count() 总和，别人 private 的行也被算进去——既泄露存在，又把原因错推给过滤条件。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const results = []
const ok = (cond, name, detail = '') => {
  results.push(!!cond)
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond || detail === '' ? '' : `  <-- ${String(detail).slice(0, 320)}`}`)
}

const home = mkdtempSync(join(tmpdir(), 'p194-home-'))
const ws = mkdtempSync(join(tmpdir(), 'p194-ws-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const A = { cwd: ws, agentId: 'A', sessionId: 'sa' }
const B = { cwd: ws, agentId: 'B', sessionId: 'sb' }
const text = (r) => String(r?.text ?? r ?? '')
const call = async (name, args, who) => {
  try { return text(await eng.call(name, args, who)) } catch (e) { return `⚠️ ${String(e?.message ?? e)}` }
}

await call('memory_remember', { content: 'P194 私密暗号：蓝莓九号仓库', project: 'p194', keywords: ['暗号'], importance: 3, scope: 'private' }, A)

const onlyHidden = await call('memory_search', { query: '蓝莓九号仓库' }, B)
ok(!onlyHidden.includes('库里有 1 条'), 'P194a 只有别人 private 时不许说「库里有 1 条」', onlyHidden)
ok(/0 条|还没有记忆/.test(onlyHidden), 'P194b 这种情况回 0 条（你能看见的）', onlyHidden)

const aSeesOwn = await call('memory_search', { query: '蓝莓九号仓库' }, A)
ok(aSeesOwn.includes('蓝莓九号仓库'), 'P194c 写它的 agent 自己仍看得到（正对照）', aSeesOwn)

await call('memory_remember', { content: 'P194 公开笔记：绿色夹子', project: 'p194', keywords: ['夹子'], importance: 2, scope: 'workspace' }, B)
const mixed = await call('memory_search', { query: '完全不存在的词' }, B)
ok(mixed.includes('这 1 条记忆') && !mixed.includes('这 2 条'), 'P194d 只有一条可见时数出来是 1（不是 2）', mixed)

await eng.close()
try { rmSync(home, { recursive: true, force: true }); rmSync(ws, { recursive: true, force: true }) } catch {}
const passed = results.filter(Boolean).length
console.log(`\n结果：${passed}/${results.length} PASS`)
process.exit(passed === results.length ? 0 : 1)
