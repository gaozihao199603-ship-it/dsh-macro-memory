// 判据：private 记忆的读写权限在**每一条路径**上都要成立。
//
// 背景（P11）：hidden 过滤原来只挂在 memory_read 的「整条读」上——
//   · 短 id 撞车时，歧义清单在权限检查之前拼好，别人的 private 记忆 id/标题/正文前 24 字照漏；
//   · memory_update 完全没过 hidden，能按 id 改别人 private 的正文或把它标 stale（等于删）。
// 这个探针用真库 + 真工具，把「读」和「写」两条路各钉一遍。
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerHooks } from 'node:module'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'macro-private-home-'))
process.env.DSH_HOME = home
const stubDir = mkdtempSync(join(tmpdir(), 'macro-private-stub-'))
const stubFile = join(stubDir, 'dsh-llm.mjs')
writeFileSync(
  stubFile,
  `export function createUserMessage(init) { return { role: 'user', ...init } }
export function boundContextSummary(text) { return String(text).slice(0, 120) }
export default { createUserMessage, boundContextSummary }
`,
  'utf8',
)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') return { url: pathToFileURL(stubFile).href, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

let failures = 0
function check(label, ok, extra) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra === undefined ? '' : '  ' + extra}`)
  if (!ok) failures++
}

const noop = () => {}
const tools = new Map()
const base = {
  webServer: { register: () => noop, registerRoutes: () => noop, route: () => noop },
  connection: { on: () => noop },
  settings: { get: () => undefined, set: noop, watch: () => noop },
  configEditor: { register: () => noop },
  reflect: { get: () => undefined },
  session: null,
  commands: { register: () => noop, list: () => [] },
  sessionPersistence: { list: async () => [] },
  tools: { register(def) { tools.set(def.name, def); return () => tools.delete(def.name) }, get: (n) => tools.get(n), list: () => [...tools.keys()] },
  systemPrompt: { section: () => noop, context: () => noop, tools: noop },
  logger: { warn: noop, info: noop, error: noop, debug: noop },
}
const ctx = new Proxy(base, { get(t, k) { return k in t ? t[k] : noop } })

const V = await import(pathToFileURL(at('vendor', 'meow-memory', 'lib', 'index.js')).href)
await V.apply(ctx, { homeDir: join(home, 'store'), promptLang: 'zh' })

const workspace = join(home, 'ws')
mkdirSync(workspace, { recursive: true })
const db = V.getDb(workspace, '.dsh-meow')
const HIDDEN = 'ppppppppaaaa0000bbbb1111cccc0001'
const MINE = 'ppppppppaaaa0000bbbb1111cccc0002'
const MINE2 = 'qqqqqqqqaaaa0000bbbb1111cccc0003'
const MINE3 = 'qqqqqqqqaaaa0000bbbb1111cccc0004'
const rh = db.insert({ level: 'fact', content: '别人的私事：门禁密码后四位 1234', project: '全局' })
const rm = db.insert({ level: 'fact', content: '我自己的事：明天打包发布', project: '全局' })
const rm2 = db.insert({ level: 'fact', content: '我自己的第二件事：整理待办', project: '全局' })
db.p('UPDATE fact SET id = ? WHERE id = ?').run(HIDDEN, rh.id)
db.p('UPDATE fact SET id = ? WHERE id = ?').run(MINE, rm.id)
db.p('UPDATE fact SET id = ? WHERE id = ?').run(MINE2, rm2.id)
const rm3 = db.insert({ level: 'fact', content: '我自己的第三件事：收尾', project: '全局' })
db.p('UPDATE fact SET id = ? WHERE id = ?').run(MINE3, rm3.id)

const exec = (hidden) => ({ agent: { session: { header: { cwd: workspace, id: 'probe-private' } } }, visibility: { hidden: new Set(hidden) } })
const asMe = exec([HIDDEN])
const readTool = tools.get('memory_read')
const updateTool = tools.get('memory_update')

const mineFull = await readTool.execute({ id: MINE }, asMe)
check('P1 自己的记忆整条读得到', mineFull?.found === true && String(mineFull.content).includes('明天打包发布'), JSON.stringify(mineFull).slice(0, 160))

const hiddenFull = await readTool.execute({ id: HIDDEN }, asMe)
check('P2 别人的 private 整条读：明说不给看', hiddenFull?.found === false && String(hiddenFull.note).includes('private 记忆'), JSON.stringify(hiddenFull).slice(0, 160))

const byPrefix = await readTool.execute({ id: 'pppppppp' }, asMe)
check(
  'P3 短 id 同时命中 private 与自己的：不许把 private 的 id/正文列进 candidates，直接读自己那条',
  byPrefix?.found === true && byPrefix.id === MINE && !JSON.stringify(byPrefix).includes('门禁密码'),
  JSON.stringify(byPrefix).slice(0, 200),
)

const hiddenUpdate = await updateTool.execute({ id: HIDDEN, content: '被别的 agent 改掉了', status: 'stale' }, asMe)
const stillThere = db.p('SELECT content, status FROM fact WHERE id = ?').get(HIDDEN)
check(
  'P4 按 id 改别人 private：拒绝，且正文/状态一个字没动',
  hiddenUpdate?.ok === false && String(hiddenUpdate.note).includes('private 记忆') && stillThere.content === '别人的私事：门禁密码后四位 1234' && stillThere.status === 'active',
  JSON.stringify(hiddenUpdate).slice(0, 160),
)

const mineUpdate = await updateTool.execute({ id: 'pppppppp', content: '我自己的事：明天打包发布（已确认）' }, asMe)
const mineAfter = db.p('SELECT content FROM fact WHERE id = ?').get(MINE)
check(
  'P5 同一个短 id 改自己那条：照旧能改（权限修完不许把正常写入也挡掉）',
  mineUpdate?.ok === true && String(mineAfter.content).includes('已确认'),
  JSON.stringify(mineUpdate).slice(0, 160),
)

const ambiguous = await readTool.execute({ id: 'qqqqqqqq' }, asMe)
check(
  'P5b 短 id 命中两条自己的：回到「不替你挑第一条」',
  ambiguous?.found === false && ambiguous?.ambiguous === true && String(ambiguous.note).includes('不止一条'),
  JSON.stringify(ambiguous).slice(0, 200),
)

const allHiddenPrefix = await readTool.execute({ id: 'ppppppppaaaa0000bbbb1111cccc0001' }, exec([HIDDEN]))
check('P6 全被 hidden 挡住时也明说 private，而不是「查不到」', allHiddenPrefix?.found === false && String(allHiddenPrefix.note).includes('private 记忆'), JSON.stringify(allHiddenPrefix).slice(0, 160))

// ── P33：写路径的去重/合并、跨层提醒、版本沿革也要过同一本隐藏账 ──
const rememberTool = tools.get('memory_remember')
const nearPrivate = '别人的私事：门禁密码后四位 1234 别往外说'
const wrote = await rememberTool.execute({ level: 'fact', content: nearPrivate, project: '全局', keywords: ['门禁', '密码', '私事', '别人', '相似', '合并', '判据', '写路径', '隐藏'], importance: 2 }, asMe)
const wroteId = String(wrote?.value?.id ?? wrote?.id ?? '')
const privateAfter = db.p('SELECT content FROM fact WHERE id = ?').get(HIDDEN)
check(
  'P7 与别人 private 相似的新写不许合并进它：另存一条，private 正文一个字没动',
  wroteId.length > 0 && wroteId !== HIDDEN && privateAfter.content === '别人的私事：门禁密码后四位 1234' && (wrote?.value?.merged ?? wrote?.merged) !== true,
  JSON.stringify({ id: wroteId.slice(0, 12), merged: wrote?.value?.merged ?? wrote?.merged }).slice(0, 160),
)

const VPHID = 'vvvvvvvvaaaa0000bbbb1111cccc0011'
const VPMINE = 'vvvvvvvvaaaa0000bbbb1111cccc0012'
const vp = db.insert({ level: 'fact', content: '发布流程 0.4.0：先备份再发', project: '版本项目' })
const vm = db.insert({ level: 'fact', content: '发布流程 0.3.0：先备份再发', project: '版本项目' })
db.p('UPDATE fact SET id = ? WHERE id = ?').run(VPHID, vp.id)
db.p('UPDATE fact SET id = ? WHERE id = ?').run(VPMINE, vm.id)
const versionRead = await readTool.execute({ id: VPMINE }, exec([HIDDEN, VPHID]))
check(
  'P8 版本沿革不列别人 private 的版本号与 id',
  versionRead?.found === true && !String(versionRead.note ?? '').includes('0.4.0') && !JSON.stringify(versionRead).includes(VPHID),
  JSON.stringify(versionRead?.note ?? '').slice(0, 200),
)

const CROSSHID = 'ccccccccaaaa0000bbbb1111dddd0021'
const ch = db.insert({ level: 'lesson', content: '跨层私事：回滚窗口只有十分钟', project: '全局' })
db.p('UPDATE lesson SET id = ? WHERE id = ?').run(CROSSHID, ch.id)
const crossWrote = await rememberTool.execute({ level: 'fact', content: '跨层私事：回滚窗口只有十分钟。', project: '全局', keywords: ['跨层', '私事', '回滚', '窗口', '十分钟', '判据', '写路径', '隐藏'], importance: 2 }, exec([HIDDEN, CROSSHID]))
const crossText = JSON.stringify(crossWrote)
check(
  'P9 跨层「另一层已有几乎一样的条目」不点名 private 条目',
  !crossText.includes(CROSSHID.slice(0, 8)) && !String(crossWrote?.value?.note ?? crossWrote?.note ?? '').includes('跨层私事'),
  crossText.slice(0, 200),
)

console.log('---')
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`)
if (failures === 0) {
  try { rmSync(home, { recursive: true, force: true }) } catch {}
  try { rmSync(stubDir, { recursive: true, force: true }) } catch {}
}
process.exit(failures === 0 ? 0 : 1)
