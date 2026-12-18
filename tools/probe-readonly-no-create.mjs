import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'p553-home-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false }, macro: { precomputed: 'on' } })
const text = (r) => String(r?.text ?? r ?? '')
const visited = []
const workspace = (tag) => { const dir = mkdtempSync(join(tmpdir(), `p553-${tag}-`)); visited.push(dir); return dir }
const files = (ws) => readdirSync(ws, { recursive: true }).map(String).sort()
const exec = (ws, tag) => ({ cwd: ws, agentId: 'P553', sessionId: `p553-${tag}` })
let pass = 0
let fail = 0
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`PASS ${name}`) }
  else { fail++; console.log(`FAIL ${name}  <-- ${detail}`) }
}

const wsSearch = workspace('search')
await eng.trust(wsSearch)
const searchText = text(await eng.call('memory_search', { query: 'p553寻宝图钥匙', project: 'ghost553', k: 5 }, exec(wsSearch, 'search')))
ok('P553a 空工作区普通检索仍给原生零条回执，带 project 也不建库或会话文件', /0 条/.test(searchText) && files(wsSearch).length === 0 && !existsSync(join(wsSearch, '.dsh-meow')), `${searchText.slice(0, 180)} :: ${files(wsSearch)}`)

let similarText = ''
try { similarText = text(await eng.call('memory_search', { mode: 'similar', id: 'p553deadbeef-0000-0000-0000-000000000000' }, exec(wsSearch, 'similar'))) } catch (err) { similarText = String(err?.message ?? err) }
ok('P553b 以缺失 ID 做相似检索仍说清没有起点，空工作区保持没有文件', /没起点|一条都没有/.test(similarText) && files(wsSearch).length === 0, `${similarText.slice(0, 200)} :: ${files(wsSearch)}`)

const wsRead = workspace('read')
await eng.trust(wsRead)
const readText = text(await eng.call('memory_read', { id: 'p553deadbeef' }, exec(wsRead, 'read')))
ok('P553c 空工作区读不存在 ID 仍给原生未找到文案，不生成库或 WAL', /一条都没有/.test(readText) && files(wsRead).length === 0, `${readText.slice(0, 180)} :: ${files(wsRead)}`)

const graphText = text(await eng.call('memory_graph', { id: 'p553deadbeef' }, exec(wsRead, 'graph')))
ok('P553d 星图聚焦读取不存在 ID 沿同一未找到回执，不因补注而建库', /一条都没有/.test(graphText) && files(wsRead).length === 0, `${graphText.slice(0, 180)} :: ${files(wsRead)}`)

const wsRaw = workspace('raw')
await eng.trust(wsRaw)
const rawTool = await eng.def('memory_read').execute({ id: 'p553rawmissing' }, { agent: { id: 'P553', session: { id: 'p553-raw', header: { cwd: wsRaw } } } })
const rawText = typeof rawTool === 'string' ? rawTool : text(rawTool)
ok('P553e 宿主直接执行读取工具也无文件副作用，错误工作区不被顺手初始化', /一条都没有/.test(rawText) && files(wsRaw).length === 0, `${rawText.slice(0, 180)} :: ${files(wsRaw)}`)

const wsList = workspace('list')
await eng.trust(wsList)
const listText = text(await eng.call('memory_search', { mode: 'list', project: 'ghost553' }, exec(wsList, 'list')))
ok('P553i 空工作区按条件列条目也保留原生零条页和提示，不建库也不记录搜索', /共 0 条/.test(listText) && /没有符合条件的条目/.test(listText) && files(wsList).length === 0, `${listText.slice(0, 180)} :: ${files(wsList)}`)

const wsReal = workspace('real')
await eng.trust(wsReal)
const realExec = exec(wsReal, 'real')
const body = 'P553 正对照：北岸观测站把潮汐表录进蓝皮航海册。'
const wrote = text(await eng.call('memory_remember', { content: body, project: 'real553', importance: 3, keywords: ['潮汐表', '北岸观测站'], scope: 'workspace' }, realExec))
const dbFile = join(wsReal, '.dsh-meow', 'memory.db')
const stored = () => {
  const db = new DatabaseSync(dbFile, { readOnly: true })
  try { return db.prepare('SELECT id, hit_count, read_count, last_accessed_at FROM fact WHERE content = ?').get(body) }
  finally { db.close() }
}
const before = stored()
const found = text(await eng.call('memory_search', { query: '潮汐表 蓝皮航海册', project: 'real553', k: 5 }, exec(wsReal, 'real-search')))
const afterSearch = stored()
const seenSearch = JSON.parse((await import('node:fs')).readFileSync(join(wsReal, '.dsh-meow', 'sessions', 'p553-real-search.json'), 'utf8'))
ok('P553g 已有库检索仍正常命中、累计 hit_count 并记入会话已搜索清单', /记忆已写入/.test(wrote) && found.includes('北岸观测站') && afterSearch.hit_count === before.hit_count + 1 && seenSearch.searched.includes(before.id), `wrote=${/记忆已写入/.test(wrote)} body=${found.includes('北岸观测站')} hits=${before.hit_count}->${afterSearch.hit_count} seen=${JSON.stringify(seenSearch.searched)} :: found=${JSON.stringify(found)}`)

const readReal = text(await eng.call('memory_read', { id: before.id }, exec(wsReal, 'real-read')))
const afterRead = stored()
const seenRead = JSON.parse((await import('node:fs')).readFileSync(join(wsReal, '.dsh-meow', 'sessions', 'p553-real-read.json'), 'utf8'))
ok('P553h 已有库普通读取仍返回正文、累计 read_count/最近访问并记入 accessed', existsSync(dbFile) && readReal.includes('蓝皮航海册') && afterRead.read_count === afterSearch.read_count + 1 && afterRead.last_accessed_at !== null && seenRead.accessed.includes(before.id), `db=${existsSync(dbFile)} hasBody=${readReal.includes('蓝皮航海册')} reads=${afterSearch.read_count}->${afterRead.read_count} last=${afterRead.last_accessed_at} accessed=${JSON.stringify(seenRead.accessed)} :: read=${JSON.stringify(readReal)}`)

const readsBeforeGraph = afterRead.read_count
const graphReal = text(await eng.call('memory_graph', { id: before.id, neighbors: 0 }, realExec))
const afterGraph = stored()
ok('P553j 有现存记忆时星图聚焦仍读得到卡片，且沿用只读约束不增加阅读计数', graphReal.includes('蓝皮航海册') && afterGraph.read_count === readsBeforeGraph, `${graphReal.slice(0, 220)} :: reads=${readsBeforeGraph}->${afterGraph.read_count}`)

for (const action of ['stats', 'hygiene', 'sources']) {
  const wsAdmin = workspace(`admin-${action}`)
  await eng.trust(wsAdmin)
  const adminOut = text(await eng.call('memory_admin', { action }, exec(wsAdmin, `admin-${action}`)))
  ok(`P554a 空工作区只读面板 ${action} 仍给正常空态，不建记忆库或旁文件`, adminOut.length > 0 && !/未完成|答不上来|打不开/.test(adminOut) && files(wsAdmin).length === 0, `${adminOut.slice(0, 180)} :: ${files(wsAdmin)}`)
}

const wsBroken554 = workspace('broken554')
await eng.trust(wsBroken554)
mkdirSync(join(wsBroken554, '.dsh-meow'))
const badDb554 = join(wsBroken554, '.dsh-meow', 'memory.db')
const badBytes554 = Buffer.from('not a sqlite database at all')
writeFileSync(badDb554, badBytes554)
const brokenOut554 = text(await eng.call('memory_admin', { action: 'stats' }, exec(wsBroken554, 'broken554')))
ok('P554b 真正坏掉的库仍先提示记忆库打不开，不把坏文件念成空库，也不改写它', brokenOut554.includes('记忆库打不开') && readFileSync(badDb554).equals(badBytes554), brokenOut554.slice(0, 220))

const stateBefore554 = files(wsReal).map((rel) => { const st = statSync(join(wsReal, rel)); return [rel, st.size, st.mtimeMs] })
const adminGood554 = []
for (const action of ['stats', 'hygiene', 'sources']) adminGood554.push(text(await eng.call('memory_admin', { action }, exec(wsReal, `good-${action}`))))
const stateAfter554 = files(wsReal).map((rel) => { const st = statSync(join(wsReal, rel)); return [rel, st.size, st.mtimeMs] })
ok('P554c 已有库的只读面板照常出结果，既有库与旁文件的大小和修改时间保持不变', adminGood554.every((s) => s.length > 0 && !/未完成|答不上来|打不开/.test(s)) && JSON.stringify(stateBefore554) === JSON.stringify(stateAfter554), JSON.stringify({ before: stateBefore554, after: stateAfter554, heads: adminGood554.map((s) => s.slice(0, 80)) }))

const NB555 = await import(pathToFileURL(at('lib', 'macro', 'neighbor.js')).href)
const user555 = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '写入节流那个窗口后来怎么定的' }] }
async function neighbor555(ws, sid, reply) {
  const calls = []
  const inj = NB555.createNeighborInjector({
    ctx: { on: () => () => {} }, config: {}, logger: () => {}, execOf: (agent) => ({ agent }),
    bridge: { tryCall: async (name, args) => { calls.push(name); return { text: reply } } },
    loadLlm: async () => ({ createUserMessage: ({ content, source }) => ({ content, source }) }),
  })
  const out = await inj.decide({ agent: { session: { id: sid, header: { cwd: ws } } } }, { kind: 'enter', messages: [user555] })
  return { calls, out }
}
const wsNeighbor555 = workspace('neighbor-empty')
await eng.trust(wsNeighbor555)
const emptyNeighbor555 = await neighbor555(wsNeighbor555, 'p555-empty', '星图邻域（1 跳，0 条）：\n\n没有连着的东西。')
const dbFiles555 = files(wsNeighbor555).filter((rel) => /memory\.db/i.test(rel))
const log555 = join(wsNeighbor555, '.dsh-meow', 'dream-debug.log')
ok('P555a 空工作区经过邻域注入决策，星图无邻居时只做一次查询、不改消息；只保留原设计的诊断日志，不为短 ID 索引建库或写数据库旁文件', emptyNeighbor555.calls.length === 1 && emptyNeighbor555.calls[0] === 'nebula_recall' && emptyNeighbor555.out.messages.length === 1 && dbFiles555.length === 0 && existsSync(log555) && /neighbor-skip pid=\d+ reason=empty/.test(readFileSync(log555, 'utf8')), JSON.stringify({ calls: emptyNeighbor555.calls, messages: emptyNeighbor555.out.messages.length, files: files(wsNeighbor555), log: existsSync(log555) ? readFileSync(log555, 'utf8') : '' }))
const recall555 = ['星图邻域（1 跳，1 条）：', '', '1. [fact] real553     强度 0.90 北岸观测站的蓝皮航海册', `  id: ${before.id}`, '  为什么：经由「潮汐表」的same-topic关联扩散而来'].join('\n')
const liveNeighbor555 = await neighbor555(wsReal, 'p555-real', recall555)
const added555 = liveNeighbor555.out.messages.length === 2 ? liveNeighbor555.out.messages[1] : null
ok('P555b 已有库的邻域注入仍读出真实节点、沿用强度过滤并附上注入消息', liveNeighbor555.calls.length === 1 && added555 !== null && JSON.stringify(added555).includes('北岸观测站'), JSON.stringify({ calls: liveNeighbor555.calls, out: liveNeighbor555.out.messages }))

const PC556 = await import(pathToFileURL(at('lib', 'macro', 'precomputed.js')).href)
const wsPreSearch556 = workspace('pre-search')
await eng.trust(wsPreSearch556)
const preSearch556 = text(await eng.call('memory_search', { query: 'P556 潮间带旧灯塔的预计算问答', expand: false, k: 5 }, exec(wsPreSearch556, 'pre-search')))
ok('P556a 开启预计算时，空工作区的显式本地检索仍给零条回执，不为水位探测建库', /0 条/.test(preSearch556) && files(wsPreSearch556).length === 0, `${preSearch556.slice(0, 160)} :: ${files(wsPreSearch556)}`)
const wsPreValid556 = workspace('pre-valid')
const ghost556 = '556b0001-1111-4111-8111-000000000001'
const rec556 = { at: Date.now(), workspace: wsPreValid556, hits: [{ id: ghost556, updated_at: 0 }], dream_at: 0, lib_count: 1, lib_at: 0 }
const valid556 = PC556.precomputedValid(rec556, { agent: { session: { header: { cwd: wsPreValid556 } } } }, () => '.dsh-meow')
ok('P556b 缺库时校验旧预计算记录只判失效，不建库', valid556 === false && files(wsPreValid556).length === 0, `valid=${valid556} :: ${files(wsPreValid556)}`)
const wsPreStore556 = workspace('pre-store')
const store556 = PC556.precomputedStore({ key: 'p556-store', query: 'P556 预计算写入对照' }, { agent: { session: { header: { cwd: wsPreStore556 } } } }, () => '.dsh-meow', '缺库时不应落盘的回执正文', [ghost556], 0)
ok('P556c 缺库时预计算落盘前核对不到真实命中，不生成记忆库', store556 === false && files(wsPreStore556).length === 0, `stored=${store556} :: ${files(wsPreStore556)}`)

console.log(`\n${pass} PASS / ${fail} FAIL`)
process.exitCode = fail === 0 ? 0 : 1
for (const dir of [home, ...visited]) try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
