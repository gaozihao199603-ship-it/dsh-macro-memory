#!/usr/bin/env node
// 布尔参数收到字符串时，回执必须说清「不是 true/false、按默认处理」，
// 不能一处当 false、一处当「没写」还一声不吭。
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const box = mkdtempSync(join(tmpdir(), 'p105-'))
const home = join(box, 'home')
const ws = join(box, 'ws')
mkdirSync(home, { recursive: true })
mkdirSync(ws, { recursive: true })
process.env.DSH_HOME = home

const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const engine = await createMacroEngine({ dataDir: join(home, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
const exec = { cwd: ws, agentId: 'probe-bool', sessionId: 's-bool' }

await engine.call('memory_remember', {
  content: '布尔参数探针：发布窗口在周四上午十点，回滚由我负责。',
  project: 'boolprobe',
  importance: 2,
  keywords: ['布尔', '参数', '探针', '发布', '窗口', '周四', '上午', '回滚', '负责'],
}, exec)

let pass = 0
let fail = 0
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`PASS ${name}`) } else { fail += 1; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`) }
}

const str = (r) => String(r?.text ?? r ?? '')

{
  const t = str(await engine.call('memory_search', { query: '发布窗口', expand: 'no', k: 3 }, exec))
  ok('B1 字符串 expand 要点名「不是 true/false」', t.includes('expand 给的是「no」') && t.includes('按 false 处理了'), t.slice(-120))
  ok('B1b 不再说「不是 true/false」，也不冒充成默认', !t.includes('不是 true/false') && !/按默认/.test(t))
}
{
  const t = str(await engine.call('memory_search', { query: '发布窗口', pack: 'yes', k: 3 }, exec))
  ok('B2 字符串 pack 要说默认关、按默认处理', t.includes('pack 给的是「yes」') && t.includes('按 true 处理了'))
}
{
  const t = str(await engine.call('memory_search', { query: '发布窗口', explain: 'no', k: 3 }, exec))
  ok('B3 explain 给字符串也说清，且不因字符串开出分项得分', t.includes('explain 给的是「no」') && !/得分/.test(t.split('explain 给的是')[0]), t.slice(-160))
}
{
  const t = str(await engine.call('memory_search', { query: '发布窗口', expand: false, pack: true, k: 3 }, exec))
  ok('B4 正对照：真布尔时不多这句', !t.includes('不是 true/false'))
}
{
  const t = str(await engine.call('memory_search', { mode: 'list', dedupe: 'no', k: 3 }, exec))
  ok('B5 列表路径也认这条规矩', t.includes('dedupe 给的是「no」'), t.slice(-160))
}

engine.close?.()
console.log(`\nALL PASS — ${pass} passed` + (fail > 0 ? `, ${fail} failed` : ''))
process.exit(fail === 0 ? 0 : 1)
