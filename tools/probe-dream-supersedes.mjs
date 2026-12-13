/**
 * P131：整理账本里那句「一次做完」给的 id 被切回 8 位，照抄会撞车。
 *
 * 病：`lib/macro/dreamledger.js` 的「已经第 N 次出现在账上」后面跟着一条可直接复制的调用，
 * 但 id 是 `String(worst.p.a).slice(0, 8)`。账里存的本来就是 `uniqueShortIdsAmong` 按这个库
 * 的实际冲突算出的最短唯一前缀（`dreamPlanPairs` 的注释写着「能直接拿去 memory_read」），
 * 可能比 8 位长；切回 8 位后同一秒写入的两条会重新撞在一起——而这句偏偏出现在
 * 「已经报过 N 次还没动」的时刻，读者照着复制只会拿到「短 id 命中不只一条」。
 *
 * 用法：node tools/probe-dream-supersedes.mjs
 */
import { at } from './_root.mjs'
import { registerHooks } from 'node:module'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'macro-dreamsup-home-'))
process.env.DSH_HOME = home

const stubDir = mkdtempSync(join(tmpdir(), 'macro-dreamsup-stub-'))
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
  console.log(`${ok === true ? 'PASS' : 'FAIL'}  ${label}${extra === undefined ? '' : '  ' + extra}`)
  if (ok !== true) failures++
}

const workspace = join(home, 'ws')
mkdirSync(workspace, { recursive: true })
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const engine = await createMacroEngine({
  dataDir: join(home, 'p131-data'),
  homeDir: home,
  projectDir: '.dsh-meow',
  meow: { autoMigrate: false },
})
await engine.trust(workspace)
const exec = { cwd: workspace, agentId: 'probe-p131', sessionId: 'sess-p131' }
const call = async (tool, args) => await engine.call(tool, args, exec)
const textOf = (res) => String(res?.text ?? res?.value ?? '')

const { supersedeCommandOf } = await import(pathToFileURL(at('lib', 'macro', 'dreamledger.js')).href)

const longId = 'collide01-aaaa-4f2c'
const cmd = supersedeCommandOf(longId)
check('P131a 处方里的 id 原样保留，不再砍到 8 位', cmd.includes(`["${longId}"]`), cmd)
check('P131b 不会只剩撞车的那 8 位前缀', !cmd.includes('["collide01"]') && !cmd.includes(`["${longId.slice(0, 8)}"]`), cmd)
check('P131c 拼出来的是一句能直接用的 memory_remember 调用', /^memory_remember\(…, supersedes: \["[^"]+"\]\)$/.test(cmd), cmd)

const first = await call('memory_remember', {
  content: '取代探针甲：这条要被接手，周四上线。',
  level: 'fact',
  project: '全局',
  keywords: ['取代', '探针', '甲', '上线', '周四', '接手', '演示', '排期'],
  importance: 2,
})
const firstId = String(textOf(first).match(/id=([0-9a-z-]+)/i)?.[1] ?? '')
check('P131d 夹具：先写一条能被接手的记忆', firstId !== '', firstId)

const second = await call('memory_remember', {
  content: '取代探针乙：改到周五上线，周四那条作废。',
  level: 'fact',
  project: '全局',
  keywords: ['取代', '探针', '乙', '上线', '周五', '作废', '演示', '排期'],
  importance: 2,
  supersedes: [firstId],
})
const secondText = textOf(second)
check('P131e 拿完整 id 去取代，回执认这条账', /已被取代|标 stale|接管/i.test(secondText), secondText.slice(0, 160))

const oldRead = textOf(await call('memory_read', { id: firstId }))
check('P131f 旧条目真的退位了（正文里带取代标记或状态不是 active）', /已被取代|stale/i.test(oldRead), oldRead.slice(0, 160))

process.exit(failures === 0 ? 0 : 1)
