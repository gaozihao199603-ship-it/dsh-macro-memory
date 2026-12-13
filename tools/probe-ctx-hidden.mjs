// 判据：context=N 带出来的「同层邻近行」也必须过可见性账。
//
// 病：memory_search 的 context 邻居来自 db.adjacentWindows()，它只按 rowid 取同层 active 行，
// 不看 hidden；渲染层又把邻居正文原样印成「↑/↓」两行（每行最多 CTX_CHARS=200 字符）。
// 结果是：一条自己可见的命中，前后挨着的别人 private 条目会带着正文进回执。
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerHooks } from 'node:module'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'macro-ctx-home-'))
process.env.DSH_HOME = home
const stubDir = mkdtempSync(join(tmpdir(), 'macro-ctx-stub-'))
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

const A_MARK = '上下文探针甲：发布窗口定在周四上午十点'
const B_SECRET = '别人的私事：备用钥匙放在消防栓后面第三块砖下'
const C_MARK = '上下文探针丙：回滚演练排在下周一'

const a = db.insert({ level: 'fact', content: A_MARK, project: '全局' })
const b = db.insert({ level: 'fact', content: B_SECRET, project: '全局' })
const c = db.insert({ level: 'fact', content: C_MARK, project: '全局' })
// 同一秒写入的 id 前 8 位一样，短 id 判据会被「把命中自己也藏掉」蒙过去：改成固定 id 的独立前缀。
const B_ID = 'ctxhid01-bbbb1111cccc2222dddd3333'
db.p('UPDATE fact SET id = ? WHERE id = ?').run(B_ID, b.id)

const exec = (hidden) => ({
  agent: { session: { header: { cwd: workspace, id: 'probe-ctx' } } },
  visibility: { self: 'probe-ctx', hidden: new Set(hidden ?? []) },
})

const search = tools.get('memory_search')
const plain = await search.execute({ query: '上下文探针甲', context: 1 }, exec([]))
const textOf = (r) => (typeof r?.text === 'string' ? r.text : JSON.stringify(r))
const plainText = textOf(plain)
check('K1 正对照：不隐藏时邻居正文本来就会出现', plainText.includes(B_SECRET.slice(0, 12)))
check('K2 正对照：命中自己的正文在', plainText.includes(A_MARK))

const asMe = await search.execute({ query: '上下文探针甲', context: 1 }, exec([B_ID]))
const meText = textOf(asMe)
check('K3 隐藏的邻居不进回执（正文一个字都不许出现）', !meText.includes('备用钥匙'))
check('K4 隐藏的邻居 id 也不出现', !meText.includes(B_ID))
check('K5 自己的命中照旧在', meText.includes(A_MARK))

const asMeShort = await search.execute({ query: '上下文探针甲', context: 1 }, exec(['ctxhid0']))
check('K6 隐藏账里的 8 位短 id 同样挡住邻居', !textOf(asMeShort).includes('备用钥匙'))

// 邻居正文在 200 字符处劈开 emoji 时，不许留孤立代理（看结构化内容，别看 JSON 转义后的字符串）
const D_HEAD = 'D'.repeat(199)
db.insert({ level: 'fact', content: `${D_HEAD}😀尾巴还在`, project: '全局' })
db.insert({ level: 'fact', content: '上下文探针戊：这条挨着上面的长邻居', project: '全局' })
const eOut = await search.execute({ query: '上下文探针戊', context: 1 }, exec([]))
const ctxRows = (eOut?.hits ?? []).flatMap((h) => [...(h?.context?.before ?? []), ...(h?.context?.after ?? [])])
const ctxText = ctxRows.map((r) => String(r?.content ?? '')).join('\n')
const loneHigh = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(ctxText)
const loneLow = /(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(ctxText)
check('K7 邻居正文按码点截断（没有孤立代理）', /D{4}/.test(ctxText) && !loneHigh && !loneLow, JSON.stringify(ctxText.slice(0, 40)))
check('K8 邻居正文真的截到了 200 以内（没有把整段 400 字塞进来）', !ctxText.includes('尾巴还在'))

// [local-patch 2026-12-13 P95] 截断要留痕：半句必须带省略号。
const longRow = ctxRows.map((r) => String(r?.content ?? '')).find((x) => x.startsWith('DDDD')) ?? ''
check('K9 被截断的邻居正文以省略号收尾', longRow.endsWith('…') && Array.from(longRow).length <= 200, JSON.stringify(longRow.slice(-8)))
db.insert({ level: 'fact', content: '上下文探针己：短邻居上游', project: '全局' })
db.insert({ level: 'fact', content: '上下文探针庚：这条挨着短邻居', project: '全局' })
const gOut = await search.execute({ query: '上下文探针庚', context: 1 }, exec([]))
const gRows = (gOut?.hits ?? []).flatMap((h) => [...(h?.context?.before ?? []), ...(h?.context?.after ?? [])])
const gText = gRows.map((r) => String(r?.content ?? '')).join('\n')
const shortRows = gRows.map((r) => String(r?.content ?? '')).filter((x) => x !== '' && !x.startsWith('DDDD'))
check('K9b 没被截断的邻居不加省略号（别把短句也标成半句）', shortRows.some((x) => x.includes('短邻居上游')) && shortRows.every((x) => !x.endsWith('…')), JSON.stringify(shortRows.map((x) => x.slice(-6))))

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} 条不成立`}`)
db.close?.()
process.exit(failures === 0 ? 0 : 1)
