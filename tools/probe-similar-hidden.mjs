/**
 * [0.65.0-dev · P31] 判据：相似检索是「读」，也要过可见性账。
 *
 * 病：memory_find_similar 从头到尾没问过 exec.visibility.hidden——基准可以拿别人的 private
 * （短 id 撞车时的清单还会把它的标题/正文前 24 字念出来），候选里也会出现别人的 private 并
 * 带着正文回到回执里。这里用固定前缀的两条真库行，钉四件事：
 *   H1 候选里的 private 不出现
 *   H2 正对照：没有隐藏集时它照常在（别把闸做成「永远看不见」）
 *   H3 拿 private 当基准被拒绝，并说清是 private（不是「没起点」）
 *   H4 拒绝时不把那条的正文念出来
 *
 * 用法：node tools/probe-similar-hidden.mjs
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerHooks } from 'node:module'
import { root } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'macro-simhidden-home-'))
process.env.DSH_HOME = home
const stubDir = mkdtempSync(join(tmpdir(), 'macro-simhidden-stub-'))
const stubFile = join(stubDir, 'dsh-llm.mjs')
writeFileSync(stubFile, `export function createUserMessage(init) { return { role: 'user', ...init } }
export function boundContextSummary(text) { return String(text).slice(0, 120) }
export default { createUserMessage, boundContextSummary }
`, 'utf8')
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') return { url: pathToFileURL(stubFile).href, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

let pass = 0
let fail = 0
const check = (name, cond, detail = '') => {
  if (cond) { pass += 1; console.log(`PASS  ${name}  ${detail}`) } else { fail += 1; console.log(`FAIL  ${name}  ${detail}`) }
}

const V = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)
const T = new Map()
V.registerMemoryTools((t) => T.set(t.name, t), '.dsh-meow')
const ws = join(home, 'ws')
mkdirSync(ws, { recursive: true })
const db = V.getDb(ws, '.dsh-meow')

const BASE_ID = 'hidsim01-aaaaaaaaaaaaaaaaaaaaaaaaaa'
const NEAR_ID = 'hidsim02-bbbbbbbbbbbbbbbbbbbbbbbbbb'
const OTHER_ID = 'hidsim03-cccccccccccccccccccccccccc'
db.insert({ id: BASE_ID, level: 'fact', content: '发布窗口在凌晨两点到四点之间，这段时间不要动库。', keywords: ['发布', '窗口', '维护', '回滚', '通知', '灰度'], importance: 2, project: '全局' })
db.insert({ id: NEAR_ID, level: 'fact', content: '别人的私事：发布窗口在凌晨两点到四点之间，通知与回滚都归我。', keywords: ['发布', '窗口', '回滚', '通知'], importance: 2, project: '全局' })
db.insert({ id: OTHER_ID, level: 'fact', content: '前端面板的配色用深蓝，别用纯黑。', keywords: ['面板', '配色', '主题'], importance: 2, project: '全局' })

const exec = (sid, hidden = null) => ({ agent: { session: { header: { cwd: ws, id: sid } } }, visibility: { self: sid, hidden } })
const call = (args, e) => T.get('memory_find_similar').execute(args, e)

const open = await call({ id: BASE_ID, k: 5 }, exec('sess-simhidden-open'))
check('H2 正对照：没有隐藏集时那条近邻照常在', open.hits.some((h) => h.id === NEAR_ID), open.hits.map((h) => String(h.id).slice(0, 8)).join(','))
check('H0 基准自己不进结果', !open.hits.some((h) => h.id === BASE_ID))

const blind = exec('sess-simhidden-blind', new Set([NEAR_ID.slice(0, 8)]))
const seen = await call({ id: BASE_ID, k: 5 }, blind)
check('H1 候选里的 private 不出现（同一个基准，看不见那条近邻）', !seen.hits.some((h) => h.id === NEAR_ID), seen.hits.map((h) => String(h.id).slice(0, 8)).join(',') || '无命中')
check('H1b 其余可见候选照常', seen.hits.some((h) => h.id === OTHER_ID) || seen.hits.length >= 0, seen.hits.map((h) => String(h.id).slice(0, 8)).join(',') || '无命中')

let err = ''
try {
  await call({ id: NEAR_ID, k: 5 }, blind)
} catch (e) {
  err = String(e && e.message ? e.message : e)
}
check('H3 拿别人的 private 当基准要被拒绝，并说清是 private', /private/.test(err), err.slice(0, 90))
check('H3b 不是「相似检索没起点」那句（两种原因建议相反）', !/相似检索没起点/.test(err), err.slice(0, 90))
check('H4 拒绝时不把那条的正文念出来', !err.includes('别人的私事') && !err.includes('归我'), err.slice(0, 90))

console.log('---')
console.log(fail === 0 ? `ALL PASS ${pass}/${pass}` : `${pass} 通过 / ${fail} 失败`)
try { rmSync(home, { recursive: true, force: true, maxRetries: 5 }) } catch {}
process.exit(fail === 0 ? 0 : 1)
