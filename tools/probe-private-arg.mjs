/**
 * P99：private / visibility 不是调用参数，写进参数里不许当没事。
 *
 * 病：`memory_remember({ private: true })` 里的 private 落在 schema 之外，没人读；
 * 回执与不传时逐字相同。用户会以为「这条只有自己看得见」，实际照旧写进共享库。
 *
 * 用法：node tools/probe-private-arg.mjs
 */
import { at } from './_root.mjs'
import { registerHooks } from 'node:module'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'macro-privarg-home-'))
process.env.DSH_HOME = home

const stubDir = mkdtempSync(join(tmpdir(), 'macro-privarg-stub-'))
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
const engine = await createMacroEngine({ dataDir: join(home, 'p99-data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await engine.trust(workspace)
const exec = { cwd: workspace, agentId: 'probe-p99', sessionId: 'sess-p99' }
const call = async (tool, args) => await engine.call(tool, args, exec)
const textOf = (r) => String(r?.text ?? r ?? '')

const asked = await call('memory_remember', {
  content: 'P99 参数面：这条带着 private 写下来（其实没有按条开关）。',
  project: 'p99',
  importance: 2,
  keywords: ['p99', '参数面', 'private', '可见性'],
  private: true,
})
const askedText = textOf(asked)
check('V1 remember 带 private 时明说「没有按条设可见性的开关」', askedText.includes('没有按条设可见性的开关'), JSON.stringify(askedText.slice(-100)))
check('V2 话里点明可见性由配置与 agent 决定', askedText.includes('config.visibility'))
check('V3 该写的还是写进去了', /记忆已写入|已经写过/.test(askedText))

const seen = await call('memory_search', { query: '参数面', k: 5 })
check('V4 正对照：同一个人能搜到（说明它确实按共享/默认可见性落地）', textOf(seen).includes('P99 参数面'))

const visSearch = await call('memory_search', { query: '参数面', visibility: 'private', k: 5 })
check('V5 search 带 visibility 时同样明说（不等于按 private 查）', textOf(visSearch).includes('没有按条设可见性的开关'))

const audit = await call('memory_audit', { scope: 'secret' })
check('V6 正对照：audit 的 scope 是自己认的参数，不多这句', !textOf(audit).includes('没有按条设可见性的开关'), JSON.stringify(textOf(audit).slice(0, 60)))

const plain = await call('memory_remember', {
  content: 'P99 参数面：这条不带 private。',
  project: 'p99',
  importance: 2,
  keywords: ['p99', '参数面', '不带'],
})
check('V7 不带这些参数时不多话', !textOf(plain).includes('没有按条设可见性的开关'))

engine.close()
if (failures > 0) {
  console.log(`\n${failures} FAILURE(S)`)
  process.exit(1)
}
console.log('\nALL PASS')
