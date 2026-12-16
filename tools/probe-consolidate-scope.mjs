// probe-consolidate-scope · 巩固摘要的可见范围要跟着材料走。
// P195：摘要以前按层默认（topic→workspace）落库，材料里只要有一条 private，私密正文就被带进工作区。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const results = []
const ok = (cond, name, detail = '') => {
  results.push(!!cond)
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond || detail === '' ? '' : `  <-- ${String(detail).slice(0, 320)}`}`)
}

const home = mkdtempSync(join(tmpdir(), 'p195-home-'))
const ws = mkdtempSync(join(tmpdir(), 'p195-ws-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const Meow = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)
const { createOwnerStore } = await import(pathToFileURL(join(root, 'lib', 'core', 'owner.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false, consolidate: 'write' } })
await eng.trust(ws)
const A = { cwd: ws, agentId: 'A', sessionId: 'sa' }
const B = { cwd: ws, agentId: 'B', sessionId: 'sb' }
const text = (r) => String(r?.text ?? r ?? '')
const call = async (name, args, who) => {
  try { return text(await eng.call(name, args, who)) } catch (e) { return `⚠️ ${String(e?.message ?? e)}` }
}
const kw = ['青柠', '尾巴', '巩固']

const bodies = [
  'P195 私密一：青柠尾巴的雨伞落在七号站台的长椅上',
  'P195 私密二：青柠尾巴把蓝色钥匙借给了隔壁修车铺',
  'P195 私密三：青柠尾巴周二改了报表里的税率列',
  'P195 私密四：青柠尾巴决定把仓库搬到地下室',
]
let last = ''
for (const body of bodies) {
  last = await call('memory_remember', { content: body, level: 'lesson', project: 'p195', keywords: kw, importance: 3, scope: 'private' }, A)
}
ok(last.includes('已自动落一条巩固摘要'), 'P195a private 材料也真的落了摘要', last.slice(-400))

const bHits = await call('memory_search', { query: '青柠尾巴' }, B)
ok(!bHits.includes('青柠尾巴'), 'P195b 别人搜不到这些 private 正文', bHits.slice(0, 260))
const bSummary = await call('memory_search', { query: '巩固', status: 'all' }, B)
ok(!bSummary.includes('巩固（'), 'P195c 摘要本身也不在别人眼里', bSummary.slice(0, 260))

const aSummary = await call('memory_search', { query: '巩固', status: 'all' }, A)
ok(aSummary.includes('巩固（'), 'P195d 写它的 agent 自己看得到摘要（正对照）', aSummary.slice(0, 260))

const pubKw = ['柠檬皮', '公开', '巩固']
const pubBodies = [
  'P195 公开一：柠檬皮的采购单贴在茶水间门口',
  'P195 公开二：柠檬皮的供应商换了新的联系人',
  'P195 公开三：柠檬皮的折扣只在大宗订单里给',
  'P195 公开四：柠檬皮的验收标准写在第二页',
]
let pubLast = ''
for (const body of pubBodies) {
  pubLast = await call('memory_remember', { content: body, level: 'lesson', project: 'p195pub', keywords: pubKw, importance: 2, scope: 'workspace' }, B)
}
ok(pubLast.includes('已自动落一条巩固摘要'), 'P195e 公开材料照常落摘要（正对照）', pubLast.slice(-300))
const aPub = await call('memory_search', { query: '柠檬皮' }, A)
ok(aPub.includes('巩固（') && aPub.includes('柠檬皮'), 'P195f 公开摘要仍然跨 agent 可见（正对照）', aPub.slice(0, 300))

// P367：巩固摘要按材料变成 private 时，不能把它的 id / 首行写进公开旧条。
const kw367 = ['火龙果', '海岸', '巩固']
const write367 = (body, scope) => call('memory_remember', { content: body, level: 'lesson', project: 'p367', keywords: kw367, importance: 2, scope }, A)
await write367('P367 公开一：火龙果海岸的潮汐表贴在门口', 'workspace')
await write367('P367 公开二：火龙果海岸的补给船每周三靠岸', 'workspace')
await write367('P367 私密：火龙果海岸的暗号是蓝鲸三号', 'private')
const db367 = Meow.getDb(ws, '.dsh-meow')
const rowsBefore367 = db367.p("SELECT id, content FROM lesson WHERE project = ? AND content LIKE 'P367%'").all('p367')
const pub1Before367 = rowsBefore367.find((r) => r.content.includes('P367 公开一'))
const pub2Before367 = rowsBefore367.find((r) => r.content.includes('P367 公开二'))
const last367 = await write367('P367 公开四：火龙果海岸的补给清单更新了', 'workspace')
const rowsAfter367 = db367.p("SELECT id, content FROM lesson WHERE project = ? AND content LIKE 'P367%'").all('p367')
const afterOf = (needle) => rowsAfter367.find((r) => r.content.includes(needle))
const pub1After367 = afterOf('P367 公开一')
const pub2After367 = afterOf('P367 公开二')
const privAfter367 = afterOf('P367 私密')
const summaryRow367 = db367.p("SELECT id, content FROM topic WHERE project = ? AND content LIKE '%巩固（%' ORDER BY created_at DESC").get('p367')
ok(last367.includes('已自动落一条巩固摘要'), 'P367 前置：混合材料确实触发了巩固摘要', last367.slice(-300))
ok(!!pub1Before367 && !!pub2Before367 && !!pub1After367 && !!pub2After367 && pub1After367.content === pub1Before367.content && pub2After367.content === pub2Before367.content, 'P367a private 摘要不写进公开旧条', (pub1After367?.content ?? '').slice(-200))
ok(!!privAfter367 && privAfter367.content.includes('已巩固进'), 'P367b 同一个人的 private 旧条仍可收到巩固句（正对照）', (privAfter367?.content ?? '').slice(-200))
const bSearch367 = await call('memory_search', { query: '火龙果', status: 'all', project: 'p367' }, B)
ok(!!summaryRow367 && !bSearch367.includes('已巩固进') && !bSearch367.includes(String(summaryRow367.id ?? '')), 'P367c 别人搜不到 private 摘要 id 与巩固句', bSearch367.slice(0, 320))
ok(last367.includes('不能写进公开旧条'), 'P367d 回执说明公开旧条为什么没动', last367.slice(-400))

// P464：归属表读不出来时，不能把「查不到 private」当成「材料全是公开」。
await call('memory_remember', { content: 'P464 旧公共条目：菠萝港的灯塔维修记录', level: 'lesson', project: 'p464old', keywords: ['菠萝', '灯塔', '旧'], importance: 2, scope: 'workspace' }, A)
const oldRow464 = db367.p("SELECT id, content FROM lesson WHERE project = 'p464old' AND content LIKE 'P464 旧公共条目%'").get()
db367.p('DROP TABLE IF EXISTS mem_owner').run()
db367.p('CREATE VIEW mem_owner AS SELECT * FROM __p464_missing_owner_source__').run()
const kw464 = ['菠萝', '灯塔', '巩固']
let last464 = ''
for (const body of [
  'P464 材料一：菠萝港灯塔的旧灯罩换了新螺丝',
  'P464 材料二：菠萝港灯塔的值班表改成两班倒',
  'P464 材料三：菠萝港灯塔的蓄电池下周送检',
  'P464 材料四：菠萝港灯塔的备用钥匙放在值班室',
]) {
  last464 = await call('memory_remember', { content: body, level: 'lesson', project: 'p464', keywords: kw464, importance: 2, scope: 'workspace' }, A)
}
const summaries464 = db367.p("SELECT id FROM topic WHERE project = 'p464' AND content LIKE '%巩固（%'").all()
ok(last464.includes('归属账暂时读不出来') && last464.includes('没有自动落巩固摘要') && summaries464.length === 0, 'P464a 归属账读不出来时不自动落巩固摘要（不把未知当公开）', last464.slice(-360))

const oldBefore464 = db367.p('SELECT content FROM lesson WHERE id = ?').get(oldRow464?.id)?.content ?? ''
const new464 = await call('memory_remember', { content: 'P464 新私密结论：菠萝港灯塔暂停开放', level: 'lesson', project: 'p464old', keywords: ['菠萝', '灯塔', '新'], importance: 2, scope: 'private', supersedes: [oldRow464?.id] }, A)
const oldAfter464 = db367.p('SELECT content FROM lesson WHERE id = ?').get(oldRow464?.id)?.content ?? ''
ok(!!oldBefore464 && oldBefore464 === oldAfter464 && new464.includes('归属账暂时读不出来') && new464.includes('还没动'), 'P464b 归属账读不出来时，private 新条不替旧条退位', new464.slice(-360))

// P468：私密巩固摘要归属记账失败时，摘要不能 active 无主留在库里。
db367.p('DROP VIEW IF EXISTS mem_owner').run()
const owner468 = createOwnerStore(db367)
if (!owner468.available) throw new Error('P468 夹具没能重建 mem_owner')
const kw468 = ['P468', '私密', '巩固']
const write468 = (body, scope) => call('memory_remember', { content: body, level: 'lesson', project: 'p468', keywords: kw468, importance: 2, scope }, A)
await write468('P468 材料一：海獭把备用钥匙藏在码头第三块木板下', 'private')
await write468('P468 材料二：海獭每周二给值班船加满淡水', 'private')
await write468('P468 材料三：海獭把潮汐表贴在仓库门后', 'private')
const trig468 = 'p468_block_owner_insert'
db367.p(`DROP TRIGGER IF EXISTS ${trig468}`).run()
db367.p(`CREATE TRIGGER ${trig468} BEFORE INSERT ON mem_owner BEGIN SELECT RAISE(ABORT, 'p468 owner unavailable'); END`).run()
let last468 = ''
try {
  last468 = await write468('P468 材料四：海獭把补给清单交给了夜班管理员', 'workspace')
} finally {
  db367.p(`DROP TRIGGER IF EXISTS ${trig468}`).run()
}
const sum468 = db367.p("SELECT id, status FROM topic WHERE project = 'p468' AND content LIKE '%巩固（%'").get()
const own468 = sum468 ? owner468.ownersOf([sum468.id]) : new Map()
const ownOne468 = own468.size === 1 ? [...own468.values()][0] : null
const b468 = await call('memory_search', { query: 'P468', project: 'p468', status: 'all' }, B)
ok(!!sum468 && sum468.status === 'archived' && ownOne468?.scope === 'private' && !b468.includes('巩固（') && !b468.includes(String(sum468.id ?? '')),
  'P468a 私密巩固摘要归属没记上时自动归档，别人搜不到它', JSON.stringify({ status: sum468?.status, ownerScope: ownOne468?.scope, text: last468.slice(-260) }))

const rows468 = db367.p("SELECT content FROM lesson WHERE project = 'p468'").all()
ok(rows468.every((r) => !r.content.includes('已巩固进')) && last468.includes('私密归属这次没有记上') && last468.includes('没有给旧条追加巩固句'),
  'P468b 归属没记上时不再给旧条追加巩固句，回执说明原因', last468.slice(-320))

// P471：隔离账 mem_owner_lost 里的 private 也是 private；ownerLookup 不能只认主表。
const kw471 = ['P471', '潮汐', '巩固']
const lost471Id = 'p471lost0001'
const now471 = Date.now()
db367.p("INSERT INTO lesson (id, title, content, importance, keywords, status, project, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
  .run(lost471Id, null, 'P471 私密材料：潮汐观测站的暗号是蓝鲸四号', 2, JSON.stringify(kw471), 'active', 'p471', now471, now471)
db367.p('INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at) VALUES (?,?,?,?,?,?)')
  .run(lost471Id, 'A', 'private', 'lesson', now471, now471)
let last471 = ''
for (const body of [
  'P471 公开材料一：潮汐观测站今天换班',
  'P471 公开材料二：潮汐观测站的风速仪检修',
  'P471 公开材料三：潮汐观测站的备用电池到货',
]) {
  last471 = await call('memory_remember', { content: body, level: 'lesson', project: 'p471', keywords: kw471, importance: 2, scope: 'workspace' }, A)
}
const sum471 = db367.p("SELECT id, content FROM topic WHERE project = 'p471' AND content LIKE '%巩固（%' ORDER BY created_at DESC").get()
const b471 = await call('memory_search', { query: 'P471 潮汐 巩固', project: 'p471', status: 'all' }, B)
ok(!!sum471 && last471.includes('已自动落一条巩固摘要') && !b471.includes('蓝鲸四号') && !b471.includes('巩固（'),
  'P471 隔离账里的 private 材料不能把巩固摘要带进工作区', JSON.stringify({ sum: !!sum471, last: last471.slice(-200), b: b471.slice(0, 200) }))

await eng.close()
try { rmSync(home, { recursive: true, force: true }); rmSync(ws, { recursive: true, force: true }) } catch {}
const passed = results.filter(Boolean).length
console.log(`\n结果：${passed}/${results.length} PASS`)
process.exit(passed === results.length ? 0 : 1)
