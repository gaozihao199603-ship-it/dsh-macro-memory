/**
 * P85：读 as_of 那一版时，「谁接手了它」得按那一刻算。
 *
 * 病：`memory_read({id, as_of})` 的版本链一行是用**现在**的库算的。回溯到取代发生之前，
 * 正文明明还是 active、没有退位标记，回执却照样说「这条已被人接手…你手上是退位的那条」。
 *
 * 用法：node tools/probe-chain-asof.mjs
 */
import { at } from './_root.mjs'
import { registerHooks } from 'node:module'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'macro-chainasof-home-'))
process.env.DSH_HOME = home

const stubDir = mkdtempSync(join(tmpdir(), 'macro-chainasof-stub-'))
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
const engine = await createMacroEngine({ dataDir: join(home, 'p85-data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await engine.trust(workspace)
const exec = { cwd: workspace, agentId: 'probe-p85', sessionId: 'sess-p85' }
const call = async (tool, args) => await engine.call(tool, args, exec)
const idOf = (text) => String(String(text ?? '').match(/id=([0-9a-z-]+)/i)?.[1] ?? '')

const first = await call('memory_remember', {
  content: '旧的安排：周五下午三点在甲区碰头。',
  project: 'p85',
  importance: 2,
  keywords: ['p85', '碰头', '安排', '甲区'],
})
const idOld = idOf(first?.text)
check('C0 先写下要被接手的那条', idOld.length > 0, idOld)

await new Promise((r) => setTimeout(r, 40))
const before = Date.now()
await new Promise((r) => setTimeout(r, 40))
const second = await call('memory_remember', {
  content: '新的安排：改到周一上午十点，在乙区碰头。',
  project: 'p85',
  importance: 2,
  keywords: ['p85', '碰头', '安排', '乙区', '改期'],
  supersedes: [idOld],
})
const idNew = idOf(second?.text)
check('C0b 接手的那条也写下了', idNew.length > 0, idNew)

const early = await call('memory_read', { id: idOld, as_of: new Date(before).toISOString() })
check('C1 取代发生之前读旧版：正文是 active，没有退位标记', /（active）/.test(String(early?.text ?? '')))
check('C1b 也不许说「已被人接手」', !String(early?.text ?? '').includes('已被人接手'), String(early?.text ?? '').split('\n').find((l) => l.includes('⛓')) ?? '（没有链行）')
check('C1c 更不许叫人去改接手那条', !String(early?.text ?? '').includes('你手上是退位的那条'))

await new Promise((r) => setTimeout(r, 40))
const late = await call('memory_read', { id: idOld, as_of: new Date(Date.now() + 1000).toISOString() })
check('C2 取代之后读同一版：链行必须回来', String(late?.text ?? '').includes('已被人接手'))
check('C2b 点名的正是接手那条', String(late?.text ?? '').includes(idNew.slice(0, 8)))

const now = await call('memory_read', { id: idOld })
check('C3 不带 as_of 仍按现在算', String(now?.text ?? '').includes('已被人接手'))

// ── P97：as_of 的邻居也要按那一刻取 ───────────────────────────────────────
const p97 = { project: 'p97', importance: 2, keywords: ['回溯邻居', 'as_of', '邻居', '时间线'] }
const mk = (content) => call('memory_remember', { ...p97, content })
await mk('回溯邻居甲：发布窗口在凌晨两点。')
await new Promise((r) => setTimeout(r, 40))
const r97b = await mk('回溯邻居乙（旧文）：回滚演练在周五。')
const id97b = idOf(r97b?.text)
await new Promise((r) => setTimeout(r, 60))
const p97b = Date.now()
await new Promise((r) => setTimeout(r, 40))
await mk('回溯邻居丙：这条写于回溯时刻之后。')
await call('memory_update', { id: id97b, content: '回溯邻居乙（新文）：回滚演练改到周六。' })
const p97B = await call('memory_search', { query: '回溯邻居', as_of: new Date(p97b).toISOString(), context: 2, k: 5, min_rel: 0 })
const p97BText = String(p97B?.text ?? '')
check('N1 as_of 的回执里不许出现回溯时刻之后才写的邻居', !p97BText.includes('回溯邻居丙'), p97BText.split('\n').find((l) => l.includes('回溯邻居丙')) ?? '')
check('N2 as_of 的邻居要按那一刻的版本：旧文在、新文不在', p97BText.includes('旧文') && !p97BText.includes('新文'), p97BText.split('\n').find((l) => l.includes('回溯邻居乙')) ?? '')
const p97Now = await call('memory_search', { query: '回溯邻居', context: 2, k: 5 })
check('N3 不带 as_of 时照旧带邻居（正对照）', String(p97Now?.text ?? '').includes('回溯邻居丙'))

engine.close()
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
