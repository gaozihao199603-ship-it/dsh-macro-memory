/**
 * P158 · 别的工作区的 private 条目不许从星图扩散里漏出来。
 *
 * 星图索引所有注册工作区的库（crossWorkspace 默认开），但可见性账是每个工作区一份：
 * 本工作区的 hidden 拿不到别处 private 的 id，于是 nebula_recall 会把它们原样印给外人。
 * 这里把「别的工作区的 private id」并进 hidden，并验证过滤真的挡住。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const { foreignPrivateIds, clearForeignPrivateCache } = await import(
  pathToFileURL(at('lib', 'core', 'foreign-private.js')).href
)
const { visibilityFor } = await import(pathToFileURL(at('lib', 'macro', 'visibility.js')).href)
const { createOwnerStore } = await import(pathToFileURL(at('lib', 'core', 'owner.js')).href)
const { filterRecallResult } = await import(
  pathToFileURL(at('vendor', 'dsh-memory-nebula', 'lib', 'host', 'privacy.js')).href
)
const { isHiddenId } = await import(
  pathToFileURL(at('vendor', 'dsh-memory-nebula', 'lib', 'host', 'privacy.js')).href
)

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p158-'))
const ws1 = path.join(tmp, 'ws1')
const ws2 = path.join(tmp, 'ws2')
const ws3 = path.join(tmp, 'ws3')
for (const ws of [ws1, ws2, ws3]) fs.mkdirSync(ws, { recursive: true })
process.env.DSH_HOME = tmp

const results = []
const check = (name, ok, extra = '') => results.push({ name, ok: Boolean(ok), extra })

fs.mkdirSync(path.join(tmp, 'storages'), { recursive: true })
fs.writeFileSync(
  path.join(tmp, 'storages', 'workspace.json'),
  JSON.stringify({ tables: { workspaces: { w1: { path: ws1 }, w2: { path: ws2 } } } }),
)

const eng = await createMacroEngine({
  dataDir: tmp,
  homeDir: tmp,
  projectDir: '.dsh-meow',
  meow: { autoMigrate: false },
})
for (const ws of [ws1, ws2, ws3]) await eng.trust(ws)

const idOf = (r) => /id=([0-9a-z-]+)/.exec(String(r?.text ?? r))?.[1] ?? ''
const A = { cwd: ws1, agentId: 'A', sessionId: 'sa' }
const B = { cwd: ws2, agentId: 'B', sessionId: 'sb' }
const C = { cwd: ws3, agentId: 'C', sessionId: 'sc' }

const p1 = await eng.call(
  'memory_remember',
  { content: '青鸟私密：三号柜钥匙在蓝鲸雕像后', level: 'fact', project: 'p158', keywords: ['青鸟私密'], importance: 2, scope: 'private' },
  A,
)
const s1 = await eng.call(
  'memory_remember',
  { content: '公开对照：海带汤要先泡再煮', level: 'fact', project: 'p158', keywords: ['海带汤'], importance: 2, scope: 'workspace' },
  A,
)
const p3 = await eng.call(
  'memory_remember',
  { content: '未注册工作区的私密：灰鲸编号G7', level: 'fact', project: 'p158', keywords: ['灰鲸'], importance: 2, scope: 'private' },
  C,
)
// B 在自己的工作区写一条，保证 ws2 的库与归属账存在
await eng.call(
  'memory_remember',
  { content: 'B 自己的公开条目', level: 'fact', project: 'p158', keywords: ['B'], importance: 1, scope: 'workspace' },
  B,
)

const pid = idOf(p1)
if (pid === '') console.log('RECEIPT>>>', JSON.stringify(p1).slice(0, 300))
const sid = idOf(s1)
const cid = idOf(p3)
check('P158 前置：三条都写进了各自的库', pid !== '' && sid !== '' && cid !== '', `${pid} / ${sid} / ${cid}`)

clearForeignPrivateCache()
let foreign = foreignPrivateIds({ home: tmp, cwd: ws2, meowDir: '.dsh-meow', fresh: true })
check('P158a 别的工作区的 private id 能读到', foreign.includes(pid), foreign.join(','))
check('P158b 别的工作区里 workspace scope 的条目不算 private', !foreign.includes(sid), sid)
check('P158c 没注册的工作区不扫（不替主人翻陌生目录）', !foreign.includes(cid), cid)

const visB = visibilityFor({ cwd: ws2, agentId: 'B', sessionId: 'sb' })
check('P158d B 的 hidden 里有别处的 private id', visB?.visibility?.hidden?.has(pid) === true, [...(visB?.visibility?.hidden ?? [])].join(','))
check('P158e B 的 hidden 里没有别处的公开条目', visB?.visibility?.hidden?.has(sid) !== true, sid)

const res = {
  hits: [
    { id: `meow:Ws1:fact:${pid}`, text: '青鸟私密：三号柜钥匙在蓝鲸雕像后', also: [] },
    { id: `meow:Ws1:fact:${sid}`, text: '公开对照：海带汤要先泡再煮', also: [] },
  ],
  seeds: [{ id: `meow:Ws1:fact:${pid}` }],
}
const filtered = filterRecallResult(res, visB?.visibility?.hidden ?? null)
const body = JSON.stringify(filtered)
check('P158f 星图扩散里别处的 private 条目不出现', !body.includes('三号柜钥匙'), body.slice(0, 200))
check('P158g 同一条公开条目照旧可见（不是把整张图都藏了）', body.includes('海带汤'), body.slice(0, 200))
check('P158h 被挡的条数算进 hiddenHits（回执能说清几条没给）', Number(filtered?.hiddenHits) === 1, String(filtered?.hiddenHits))

const visA = visibilityFor({ cwd: ws1, agentId: 'A', sessionId: 'sa' })
check('P158i 自己工作区的 private 不被自己挡掉', visA?.visibility?.hidden?.has(pid) !== true, [...(visA?.visibility?.hidden ?? [])].join(','))

const p2 = await eng.call(
  'memory_remember',
  { content: '青鸟私密第二条：白鲸码头17号', level: 'fact', project: 'p158', keywords: ['白鲸'], importance: 2, scope: 'private' },
  A,
)
const pid2 = idOf(p2)
const cached = foreignPrivateIds({ home: tmp, cwd: ws2, meowDir: '.dsh-meow' })
const fresh = foreignPrivateIds({ home: tmp, cwd: ws2, meowDir: '.dsh-meow', fresh: true })
check('P158j 别的库一改就重读（不靠固定 TTL，刚写成 private 的那条立刻被挡）', cached.includes(pid2), cached.join(','))
check('P158k fresh 重扫结果一致', fresh.includes(pid2), fresh.join(','))

// 新登记的工作区也要在下一次就算进来（注册表每次重读，不吃缓存）
fs.writeFileSync(
  path.join(tmp, 'storages', 'workspace.json'),
  JSON.stringify({ tables: { workspaces: { w1: { path: ws1 }, w2: { path: ws2 }, w3: { path: ws3 } } } }),
)
const late = foreignPrivateIds({ home: tmp, cwd: ws2, meowDir: '.dsh-meow' })
check('P158k2 新登记的工作区不用等缓存过期就扫到', late.includes(cid), late.join(','))

// 没有注册表时退回空名单，不能因此让工具调用失败
const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'p158-bare-'))
clearForeignPrivateCache()
check('P158l 没有注册表就返回空名单', foreignPrivateIds({ home: bare, cwd: ws2, fresh: true }).length === 0)

// 星图节点 id 带前缀：旧写法只比 startsWith(裸 id)，private 节点在星图里从来没被挡过。
check(
  'P158m 带前缀的星图节点 id 也认得出（meow:工作区:层:id）',
  isHiddenId(new Set([pid]), `meow:Ws1:fact:${pid}`) === true,
  `meow:Ws1:fact:${pid}`,
)
check(
  'P158n 短 id 也认得出带前缀的节点 id',
  isHiddenId(new Set([pid.slice(0, 8)]), `meow:Ws1:fact:${pid}`) === true,
  pid.slice(0, 8),
)
check(
  'P158o 公开条目的节点 id 不被误挡',
  isHiddenId(new Set([pid]), `meow:Ws1:fact:${sid}`) === false,
  sid,
)

// 口径也要有个钉子：workspace 跨工作区扩散是有意的，别把它当泄漏又改回「全挡」。
const decisionsDoc = fs.readFileSync(at('docs', 'DECISIONS.md'), 'utf8')
const glossaryDoc = fs.readFileSync(at('docs', 'GLOSSARY.md'), 'utf8')
check(
  'P158p D-22 与词表都写清 workspace 不是检索硬边界',
  /## D-22 [\s\S]{0,400}?workspace/.test(decisionsDoc)
    && /只有 `private` 是硬边界/.test(decisionsDoc)
    && /不是检索硬边界/.test(glossaryDoc),
)

// P465：别处库/注册表暂时读不到时，已经缓存的 private 名单不能丢。
const home465 = fs.mkdtempSync(path.join(os.tmpdir(), 'p465-'))
const wsA465 = path.join(home465, 'wsA')
const wsB465 = path.join(home465, 'wsB')
fs.mkdirSync(path.join(home465, 'storages'), { recursive: true })
fs.mkdirSync(path.join(wsA465, '.dsh-meow'), { recursive: true })
fs.mkdirSync(wsB465, { recursive: true })
const reg465 = path.join(home465, 'storages', 'workspace.json')
fs.writeFileSync(reg465, JSON.stringify({ tables: { workspaces: { a: { path: wsA465 }, b: { path: wsB465 } } } }))
const db465 = path.join(wsA465, '.dsh-meow', 'memory.db')
const make465 = () => {
  fs.rmSync(db465, { force: true })
  const db = new DatabaseSync(db465)
  db.exec('CREATE TABLE mem_owner (id TEXT PRIMARY KEY, scope TEXT)')
  db.prepare('INSERT INTO mem_owner (id, scope) VALUES (?, ?)').run('p465private1', 'private')
  db.close()
}
make465()
clearForeignPrivateCache()
const base465 = foreignPrivateIds({ home: home465, cwd: wsB465, fresh: true })
check('P465 前置：别的工作区 private 能读到', base465.includes('p465private1'), base465.join(','))

fs.renameSync(db465, `${db465}.away`)
const gone465 = foreignPrivateIds({ home: home465, cwd: wsB465, fresh: true })
check('P465a 别处库暂时不在时保留上次名单', gone465.includes('p465private1'), gone465.join(','))
fs.renameSync(`${db465}.away`, db465)

clearForeignPrivateCache()
foreignPrivateIds({ home: home465, cwd: wsB465, fresh: true })
fs.writeFileSync(db465, 'not a sqlite database')
const broken465 = foreignPrivateIds({ home: home465, cwd: wsB465, fresh: true })
check('P465b 别处库损坏重读失败时仍保留旧名单', broken465.includes('p465private1'), broken465.join(','))

make465()
clearForeignPrivateCache()
foreignPrivateIds({ home: home465, cwd: wsB465, fresh: true })
fs.writeFileSync(reg465, '{not json')
const regBroken465 = foreignPrivateIds({ home: home465, cwd: wsB465 })
check('P465c 注册表暂时读不出也不丢已缓存的隐藏集合', regBroken465.includes('p465private1'), regBroken465.join(','))
clearForeignPrivateCache()

// P469：别的工作区归属写入失败时，private 记在 mem_owner_lost，跨工作区读取也要认这张隔离表。
const home469 = fs.mkdtempSync(path.join(os.tmpdir(), 'p469-'))
const wsA469 = path.join(home469, 'wsA')
const wsB469 = path.join(home469, 'wsB')
fs.mkdirSync(path.join(home469, 'storages'), { recursive: true })
fs.mkdirSync(path.join(wsA469, '.dsh-meow'), { recursive: true })
fs.mkdirSync(wsB469, { recursive: true })
fs.writeFileSync(
  path.join(home469, 'storages', 'workspace.json'),
  JSON.stringify({ tables: { workspaces: { a: { path: wsA469 }, b: { path: wsB469 } } } }),
)
const db469file = path.join(wsA469, '.dsh-meow', 'memory.db')
const db469 = new DatabaseSync(db469file)
db469.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, content TEXT)')
const store469 = createOwnerStore(db469)
const ready469 = store469.available === true
db469.exec("CREATE TRIGGER p469_no_owner BEFORE INSERT ON mem_owner BEGIN SELECT RAISE(ABORT, 'p469 owner write blocked'); END")
const ok469 = store469.record('p469lost0001', { owner: 'agentA', level: 'fact', scope: 'private' })
const lost469 = db469.prepare('SELECT id FROM mem_owner_lost WHERE id = ?').get('p469lost0001')
db469.close()
check('P469 前置：owner 写入失败后 private 记进隔离表', ready469 && ok469 === false && Boolean(lost469), String(ok469))
clearForeignPrivateCache()
const got469 = foreignPrivateIds({ home: home469, cwd: wsB469, meowDir: '.dsh-meow', fresh: true })
check('P469a 跨工作区读取 private 时也认 mem_owner_lost', got469.includes('p469lost0001'), got469.join(','))
const filtered469 = filterRecallResult(
  {
    hits: [{ id: 'meow:WsA:fact:p469lost0001', text: '隔离私密：蓝鲸坐标 31N', also: [] }],
    seeds: [{ id: 'meow:WsA:fact:p469lost0001' }],
  },
  new Set(got469),
)
check(
  'P469b 隔离表里的 private 从星图扩散里被挡住',
  !JSON.stringify(filtered469).includes('蓝鲸坐标') && Number(filtered469?.hiddenHits) === 1,
  JSON.stringify(filtered469).slice(0, 160),
)
clearForeignPrivateCache()

// P476：主表已有 workspace/global 时，残留的隔离账 private 不能继续把这条跨工作区藏住。
const home476 = fs.mkdtempSync(path.join(os.tmpdir(), 'p476-foreign-'))
const wsA476 = path.join(home476, 'wsA')
const wsB476 = path.join(home476, 'wsB')
fs.mkdirSync(path.join(home476, 'storages'), { recursive: true })
fs.mkdirSync(path.join(wsA476, '.dsh-meow'), { recursive: true })
fs.mkdirSync(wsB476, { recursive: true })
fs.writeFileSync(
  path.join(home476, 'storages', 'workspace.json'),
  JSON.stringify({ tables: { workspaces: { a: { path: wsA476 }, b: { path: wsB476 } } } }),
)
const db476file = path.join(wsA476, '.dsh-meow', 'memory.db')
const db476 = new DatabaseSync(db476file)
const store476 = createOwnerStore(db476)
store476.available
db476.exec("INSERT INTO mem_owner (id, owner, scope, visibility, level, created_at, updated_at, private_since) VALUES ('p476workspace','A','workspace','workspace','fact',1,1,NULL)")
db476.exec("INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at, private_since) VALUES ('p476workspace','A','private','fact',1,1,1)")
db476.close()
clearForeignPrivateCache()
const got476 = foreignPrivateIds({ home: home476, cwd: wsB476, meowDir: '.dsh-meow', fresh: true })
check('P476b 跨工作区读 private 时主表优先，不被残留隔离行挡住 workspace', got476.includes('p476workspace') === false, got476.join(','))
clearForeignPrivateCache()

// P478：同一个工作区的路径写法不同（\ 与 /、./ 等）时，不能把自己的库当成「别人的库」
// 把自己的 private 也塞进隐藏集，否则本人读不到自己写的 private。
const home478 = fs.mkdtempSync(path.join(os.tmpdir(), 'p478-'))
const wsA478 = path.join(home478, 'wsA478')
const wsB478 = path.join(home478, 'wsB478')
fs.mkdirSync(path.join(home478, 'storages'), { recursive: true })
fs.mkdirSync(path.join(wsA478, '.dsh-meow'), { recursive: true })
fs.mkdirSync(wsB478, { recursive: true })
const altA478 = wsA478.split(path.sep).join('/') + '/.'
fs.writeFileSync(
  path.join(home478, 'storages', 'workspace.json'),
  JSON.stringify({ tables: { workspaces: { a: { path: altA478 }, b: { path: wsB478 } } } }),
)
const db478 = new DatabaseSync(path.join(wsA478, '.dsh-meow', 'memory.db'))
db478.exec('CREATE TABLE mem_owner (id TEXT PRIMARY KEY, scope TEXT)')
db478.prepare('INSERT INTO mem_owner (id, scope) VALUES (?, ?)').run('p478own0001', 'private')
db478.close()
clearForeignPrivateCache()
const own478 = foreignPrivateIds({ home: home478, cwd: wsA478, meowDir: '.dsh-meow', fresh: true })
check('P478a 同一工作区的不同路径写法不能把自己的 private 当成别处 private', !own478.includes('p478own0001'), own478.join(','))
const other478 = foreignPrivateIds({ home: home478, cwd: wsB478, meowDir: '.dsh-meow', fresh: true })
check('P478b 换个写法的工作区仍能被认成别的工作区并挡住 private', other478.includes('p478own0001'), other478.join(','))
clearForeignPrivateCache()

let failed = 0
for (const one of results) {
  if (!one.ok) failed += 1
  console.log(`${one.ok ? 'PASS' : 'FAIL'} ${one.name}${one.extra ? `  [${one.extra}]` : ''}`)
}
console.log(`\n${results.length - failed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
