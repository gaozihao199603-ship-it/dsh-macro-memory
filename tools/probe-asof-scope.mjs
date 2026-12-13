/**
 * P98：as_of 只被读路径认，别的工具收到它时不许装没事。
 *
 * 病：`memory_remember({ as_of })` / `memory_project({ as_of })` / `memory_admin({ as_of })`
 * 里 as_of 被静默丢掉，回执与不传时逐字相同——用户会以为「写进昨天」「按那一刻看项目」生效了。
 *
 * 用法：node tools/probe-asof-scope.mjs
 */
import { at } from './_root.mjs'
import { registerHooks } from 'node:module'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'macro-asofscope-home-'))
process.env.DSH_HOME = home

const stubDir = mkdtempSync(join(tmpdir(), 'macro-asofscope-stub-'))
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

const workspace = join(home, 'ws')
mkdirSync(workspace, { recursive: true })
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const engine = await createMacroEngine({ dataDir: join(home, 'p98-data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await engine.trust(workspace)
const exec = { cwd: workspace, agentId: 'probe-p98', sessionId: 'sess-p98' }
const call = async (tool, args) => await engine.call(tool, args, exec)
const textOf = (r) => String(r?.text ?? r ?? '')

const AS_OF = '2026-01-01'

const wrote = await call('memory_remember', {
  content: 'P98 参数面：这条记忆带着 as_of 写下来。',
  project: 'p98',
  importance: 2,
  keywords: ['p98', '参数面', 'as_of', '写入'],
  as_of: AS_OF,
})
const wroteText = textOf(wrote)
check('S1 remember 带 as_of 时明说它不生效', wroteText.includes('as_of 在 memory_remember 上不生效'), JSON.stringify(wroteText.slice(-90)))
check('S2 话里点明「写入总是记在当前时刻」', wroteText.includes('写入总是记在当前时刻'))
check('S3 该写的还是写进去了', /记忆已写入|已经写过/.test(wroteText))

const plain = await call('memory_remember', {
  content: 'P98 参数面：这条不带 as_of。',
  project: 'p98',
  importance: 2,
  keywords: ['p98', '参数面', '不带'],
})
check('S4 不带 as_of 时不多话', !textOf(plain).includes('不生效'), JSON.stringify(textOf(plain).slice(0, 60)))

const proj = await call('memory_project', { project: 'p98', as_of: AS_OF })
check('S5 project 带 as_of 时明说它不生效', textOf(proj).includes('as_of 在 memory_project 上不生效'))

const admin = await call('memory_admin', { action: 'stats', as_of: AS_OF })
check('S6 admin 带 as_of 时明说它不生效', textOf(admin).includes('as_of 在 memory_admin 上不生效'))

const found = await call('memory_search', { query: '参数面', as_of: new Date().toISOString(), k: 5 })
const foundText = textOf(found)
check('S7 正对照：search 认 as_of，不加这句免责', !foundText.includes('as_of 在 memory_search 上不生效'), JSON.stringify(foundText.slice(0, 70)))
check('S8 正对照：search 的 as_of 确实生效（回执有回溯抬头）', foundText.includes('as_of='))

const readOne = await call('memory_read', { id: 'nosuchid', as_of: AS_OF })
check('S9 正对照：read 认 as_of，不加这句免责', !textOf(readOne).includes('as_of 在 memory_read 上不生效'), JSON.stringify(textOf(readOne).slice(0, 60)))

// [local-patch 2026-12-13 P136] graph / bridge / similar 都按「现在」现算：传 as_of 只会被静默忽略，
// 把此刻的邻居或相似条目当成那一刻的证据。这三种模式必须当面拒绝，而不是照旧返回现在的结果。
const rejectOf = async (args) => {
  try {
    const r = await call('memory_search', args)
    return { threw: false, text: textOf(r) }
  } catch (err) {
    return { threw: true, text: String(err?.message ?? err) }
  }
}
for (const [label, args] of [
  ['S10 graph 带 as_of 当面拒绝', { query: '参数面', mode: 'graph', as_of: AS_OF }],
  ['S11 bridge 带 as_of 当面拒绝', { query: '参数面', mode: 'bridge', as_of: AS_OF, min_rel: 0 }],
  ['S12 similar 带 as_of 当面拒绝', { mode: 'similar', id: 'nosuchid', as_of: AS_OF }],
]) {
  const r = await rejectOf(args)
  check(label, r.threw && r.text.includes('不读历史版本') && r.text.includes('一条都没查'), JSON.stringify(r.text.slice(0, 80)))
}
const graphNow = await rejectOf({ query: '参数面', mode: 'graph' })
check('S13 正对照：graph 不带 as_of 照旧能查', !graphNow.threw, JSON.stringify(graphNow.text.slice(0, 60)))

engine.close()
if (failures > 0) {
  console.log(`\n${failures} FAILURE(S)`)
  process.exit(1)
}
console.log('\nALL PASS')
