import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'p553-home-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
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

console.log(`\n${pass} PASS / ${fail} FAIL`)
process.exitCode = fail === 0 ? 0 : 1
for (const dir of [home, ...visited]) try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
