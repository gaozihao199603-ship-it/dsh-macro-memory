// [local-patch 2026-12-14 P175] scope 以前改不了：private 写错就永远锁死，回执却教人「把 scope 改成
// workspace」。这里把「谁能改、改成什么、别人还能不能看见」钉住。
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'p175-scope-home-'))
const ws = mkdtempSync(join(tmpdir(), 'p175-scope-ws-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const { ownerStoreFor } = await import(pathToFileURL(at('lib', 'macro', 'visibility.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const A = { cwd: ws, agentId: 'A', sessionId: 'sa' }
const B = { cwd: ws, agentId: 'B', sessionId: 'sb' }
const text = (r) => String(r?.text ?? r ?? '')
const call = async (name, args, who) => {
  try {
    return { ok: true, text: text(await eng.call(name, args, who)) }
  } catch (err) {
    return { ok: false, text: String(err?.message ?? err) }
  }
}
const results = []
const ok = (cond, name, extra = '') => results.push({ cond: Boolean(cond), name, extra })

const w = await call('memory_remember', { content: 'P175 甲：底价 120 万，先别外传。', level: 'fact', project: 'p175s', keywords: ['底价'], importance: 3, scope: 'private' }, A)
const id = /id=([0-9a-z-]+)/.exec(w.text)?.[1] ?? ''
ok(id !== '', 'P175 前置：A 写一条 private 并拿到 id', w.text.slice(0, 160))

const bBefore = await call('memory_search', { query: 'P175 甲', k: 10 }, B)
ok(!bBefore.text.includes('底价 120 万'), 'P175a private 时 B 搜不到正文', bBefore.text.slice(0, 160))

const promote = await call('memory_update', { id, scope: 'workspace' }, A)
ok(promote.text.includes('已改成 workspace') && promote.text.includes('正文没动'), 'P175b A 能把自己的 private 改成 workspace', promote.text.slice(0, 200))

const bAfter = await call('memory_read', { id }, B)
ok(bAfter.text.includes('底价 120 万'), 'P175c 改成 workspace 后 B 读得到', bAfter.text.slice(0, 160))

const steal = await call('memory_update', { id, scope: 'private' }, B)
ok(steal.text.includes('只有写它的那个 agent') && steal.text.includes('A'), 'P175d B 改不了别人条目的可见范围', steal.text.slice(0, 200))

const back = await call('memory_update', { id, scope: 'private' }, A)
ok(back.text.includes('已改成 private'), 'P175e A 能改回 private', back.text.slice(0, 200))
const bAgain = await call('memory_read', { id }, B)
ok(bAgain.text.includes('不给你看'), 'P175f 改回 private 后 B 又看不到了', bAgain.text.slice(0, 160))

const combined = await call('memory_update', { id, scope: 'workspace', status: 'stale' }, A)
ok(combined.text.includes('已改成 workspace') && combined.text.includes('已更新'), 'P175g 改范围可以和改状态一起做', combined.text.slice(0, 240))

const same = await call('memory_update', { id, scope: 'workspace' }, A)
ok(same.text.includes('已经是 workspace'), 'P175h 同值不假装改过', same.text.slice(0, 160))

const bad = await call('memory_update', { id, scope: 'public' }, A)
ok(bad.text.includes('只认 private / workspace / global'), 'P175i 非法取值要说清三个选项', bad.text.slice(0, 160))
const shape = await call('memory_update', { id, scope: ['workspace'] }, A)
ok(shape.text.includes('scope 要给成字符串'), 'P175j 形状不对要说清', shape.text.slice(0, 160))

// [local-patch 2026-12-14 P176] private 时期的旧正文不能跟着公开
const w2 = await call('memory_remember', { content: 'P175 私密草稿：口令 xyz-175k', project: 'p175s', keywords: ['草稿'], importance: 3, scope: 'private' }, A)
const id2 = /id=([0-9a-z-]+)/.exec(w2.text)?.[1] ?? ''
await call('memory_update', { id: id2, content: 'P175 公开后的正文' }, A)
const promote2 = await call('memory_update', { id: id2, scope: 'workspace' }, A)
const bHist = await call('memory_read', { id: id2, history: true }, B)
ok(!bHist.text.includes('xyz-175k'), 'P175k 改成 workspace 后 B 看不到 private 时期留底的旧草稿', bHist.text.slice(0, 200))
ok(promote2.text.includes('旧版正文已清掉') && promote2.text.includes('看不到你私下的草稿'), 'P175l 改范围的回执要说清清掉了哪些旧版', promote2.text.slice(0, 240))

// [local-patch 2026-12-14 P177] 只清 private 那一段，private 之前的公开历史要留着；当前版要跟正文一致
const w3 = await call('memory_remember', { content: 'P177 公开第一版', project: 'p175s', keywords: ['历史'], importance: 2 }, A)
const id3 = /id=([0-9a-z-]+)/.exec(w3.text)?.[1] ?? ''
await call('memory_update', { id: id3, content: 'P177 公开第二版' }, A)
await call('memory_update', { id: id3, scope: 'private' }, A)
await call('memory_update', { id: id3, content: 'P177 私密草稿' }, A)
const back3 = await call('memory_update', { id: id3, scope: 'workspace' }, A)
const aHist = await call('memory_read', { id: id3, history: true }, A)
ok(aHist.text.includes('P177 公开第一版'), 'P177a private 之前的公开历史要留着', aHist.text.slice(0, 260))
const restorePart = aHist.text.split('可 restore 的旧版')[1] ?? ''
ok(!restorePart.includes('P177 私密草稿') && aHist.text.includes('P177 私密草稿　←当前'), 'P177b private 草稿只作为当前正文出现，不许进可退旧版', aHist.text.slice(0, 260))
ok(back3.text.includes('private 时期留下的旧版正文已清掉'), 'P177c 回执只清 private 那一段', back3.text.slice(0, 220))

// [local-patch 2026-12-14 P179] P177 只 ALTER 不补值：老库里已有的 private 行 private_since 是 NULL，
// 改成 workspace 时按 since=0 把全部历史清掉——安全方向对，但要把「补值」本身钉住。
const { DatabaseSync } = await import('node:sqlite')
const dbFile = join(ws, '.dsh-meow', 'memory.db')
const sql = (q) => {
  const d = new DatabaseSync(dbFile)
  try { return d.exec(q) } finally { d.close() }
}
const scalar = (q) => {
  const d = new DatabaseSync(dbFile)
  try { return d.prepare(q).get() } finally { d.close() }
}
const w4 = await call('memory_remember', { content: 'P179 公开第一版', project: 'p175s', keywords: ['老库'], importance: 2 }, A)
const id4 = /id=([0-9a-z-]+)/.exec(w4.text)?.[1] ?? ''
await call('memory_update', { id: id4, content: 'P179 公开第二版' }, A)
await call('memory_update', { id: id4, scope: 'private' }, A)
await call('memory_update', { id: id4, content: 'P179 私密草稿' }, A)
// 模拟 P177 之前写下的 private 行：列在、值是 NULL
sql(`UPDATE mem_owner SET private_since = NULL WHERE id = '${id4}'`)
// 新进程第一次打开库时 ensureTable 会补值；这里用一个新建的 store 实例模拟「新进程」
const { createOwnerStore } = await import(pathToFileURL(at('lib', 'core', 'owner.js')).href)
const freshDb = new DatabaseSync(dbFile)
const freshStore = createOwnerStore(freshDb)
void freshStore.available
const since = scalar(`SELECT private_since FROM mem_owner WHERE id = '${id4}'`)?.private_since
ok(Number(since) > 0, 'P179a 老库 private 行的 private_since 会被补上（不再是 NULL）', String(since))
// 再退回 NULL，验证方向：分不清哪段是私密时期时宁可多清，不把草稿留在历史里
sql(`UPDATE mem_owner SET private_since = NULL WHERE id = '${id4}'`)
const back4 = await call('memory_update', { id: id4, scope: 'workspace' }, A)
const hist4 = await call('memory_read', { id: id4, history: true }, B)
const restore4 = hist4.text.split('可 restore 的旧版')[1] ?? ''
ok(!restore4.includes('P179 私密草稿'), 'P179b 老库条目改成 workspace 后，私密草稿不许进可退旧版', hist4.text.slice(0, 220))
ok(back4.text.includes('旧版正文已清掉'), 'P179c 老库条目的回执也要说清清掉了旧版', back4.text.slice(0, 220))

// [local-patch 2026-12-16 P415] 清理 private 历史后重建的「当前版本」必须拿完整语义字段，
// 不能拿 currentRow 的精简视图把 project / keywords / importance 等从版本账里抹掉。
const asOf415 = new Date(Date.now() + 60_000).toISOString()
let doc415 = {}
try { doc415 = JSON.parse(String(scalar(`SELECT doc FROM memory_validity WHERE memory_id = '${id3}' ORDER BY id DESC LIMIT 1`)?.doc ?? '{}')) } catch { doc415 = {} }
ok(doc415.project === 'p175s', 'P415a 重建的当前版本保留项目归属', JSON.stringify({ project: doc415.project, keywords: doc415.keywords, importance: doc415.importance }))
ok(Array.isArray(doc415.keywords) && doc415.keywords.includes('历史'), 'P415b 重建的当前版本保留关键词', String(doc415.keywords))
ok(Number(doc415.importance) === 2, 'P415c 重建的当前版本保留重要性', String(doc415.importance))
const scoped415 = await call('memory_search', { query: 'P177 私密草稿', project: 'p175s', as_of: asOf415, k: 10 }, B)
ok(scoped415.text.includes('P177 私密草稿'), 'P415d 改范围后按项目回溯仍能搜到这条', scoped415.text.slice(0, 260))
const read415 = await call('memory_read', { id: id3, as_of: asOf415 }, B)
ok(read415.text.includes('项目：p175s'), 'P415e 改范围后 as_of 读取仍显示项目', read415.text.slice(0, 260))

// [local-patch 2026-12-17 P463] 归属账写失败也要如实说不落盘
const w6 = await call('memory_remember', { content: 'P463 写入失败保护：私密原稿 463', project: 'p175s', keywords: ['P463写入'], importance: 3, scope: 'private' }, A)
const id6 = /id=([0-9a-z-]+)/.exec(w6.text)?.[1] ?? ''
sql(`CREATE TRIGGER p463_block_owner BEFORE UPDATE ON mem_owner WHEN OLD.id = '${id6}' AND NEW.scope <> OLD.scope BEGIN SELECT RAISE(ABORT, 'P463 owner write blocked'); END`)
const fail6 = await call('memory_update', { id: id6, scope: 'workspace' }, A)
ok(fail6.text.includes('可见范围这次没有落盘') && !fail6.text.includes('已改成 workspace'), 'P463a 归属账写失败时不许假装改了范围', fail6.text.slice(0, 260))
const read6 = await call('memory_read', { id: id6 }, B)
ok(read6.text.includes('不给你看'), 'P463b 写失败后仍是原来的 private 范围', read6.text.slice(0, 180))

// [local-patch 2026-12-17 P472] 隔离账里的 private 也要有 private_since：
// 改范围时只清 private 时期历史，不能因为读不到起点就把更早的公开历史一起删掉。
const w8 = await call('memory_remember', { content: 'P472 公开第一版', project: 'p175s', keywords: ['P472历史'], importance: 2 }, A)
const id8 = /id=([0-9a-z-]+)/.exec(w8.text)?.[1] ?? ''
await call('memory_update', { id: id8, content: 'P472 公开第二版' }, A)
await call('memory_update', { id: id8, scope: 'private' }, A)
await call('memory_update', { id: id8, content: 'P472 私密草稿' }, A)
const { DatabaseSync: Db472 } = await import('node:sqlite')
const db472 = new Db472(dbFile)
const lostCols472 = db472.prepare('PRAGMA table_info(mem_owner_lost)').all().map((one) => one.name)
const sinceCol472 = lostCols472.includes('private_since') ? ', private_since' : ''
const sinceVal472 = lostCols472.includes('private_since') ? ', private_since' : ''
sql(`INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at${sinceCol472}) SELECT id, owner, scope, level, created_at, updated_at${sinceVal472} FROM mem_owner WHERE id = '${id8}'`)
sql(`DELETE FROM mem_owner WHERE id = '${id8}'`)
const back8 = await call('memory_update', { id: id8, scope: 'workspace' }, A)
const hist8 = await call('memory_read', { id: id8, history: true }, B)
const restorePart8 = hist8.text.split('可 restore 的旧版')[1] ?? ''
ok(hist8.text.includes('P472 公开第一版'), 'P472a 隔离账里的 private 改范围时保留更早的公开历史', hist8.text.slice(0, 260))
ok(!restorePart8.includes('P472 私密草稿'), 'P472b 隔离账里的 private 草稿仍进不了可退旧版', hist8.text.slice(0, 260))
ok(back8.text.includes('private 时期留下的旧版正文已清掉'), 'P472c 回执说明只清 private 那一段', back8.text.slice(0, 240))
sql("CREATE TRIGGER p472_block_owner BEFORE INSERT ON mem_owner WHEN NEW.id = 'p472lost0001' BEGIN SELECT RAISE(ABORT, 'P472 owner write blocked'); END")
const store472 = createOwnerStore(db472)
const ready472 = store472.available === true
const ok472 = store472.record('p472lost0001', { owner: 'A', scope: 'private', level: 'fact' })
let lostSince472 = 0
try {
  lostSince472 = Number(db472.prepare('SELECT private_since FROM mem_owner_lost WHERE id = ?').get('p472lost0001')?.private_since ?? 0) || 0
} catch {}
db472.close()
sql('DROP TRIGGER p472_block_owner')
ok(ready472 && ok472 === false && lostSince472 > 0, 'P472d 归属写入失败进隔离账时也记下 private_since', String(lostSince472))

// [local-patch 2026-12-17 P463] 归属账读失败要在改范围前挡住（空 Map 不等于无主）
const w7 = await call('memory_remember', { content: 'P463 读失败保护：私密原稿 463r', project: 'p175s', keywords: ['P463读取'], importance: 3, scope: 'private' }, A)
const id7 = /id=([0-9a-z-]+)/.exec(w7.text)?.[1] ?? ''
sql('DROP TABLE mem_owner')
sql('CREATE VIEW mem_owner AS SELECT * FROM _p463_missing_owner')
const fail7 = await call('memory_update', { id: id7, scope: 'workspace' }, A)
ok(fail7.text.includes('归属账暂时读不出来') && !fail7.text.includes('已改成 workspace'), 'P463c 归属账读失败时不许把 private 当成无主', fail7.text.slice(0, 260))

// [local-patch 2026-12-17 P473] 隔离账里的 private 也要进归属概览与 agent 统计。
const ws473 = join(home, 'ws-p473-census')
mkdirSync(join(ws473, '.dsh-meow'), { recursive: true })
const db473 = new Db472(join(ws473, '.dsh-meow', 'memory.db'))
const store473 = createOwnerStore(db473)
const ready473 = store473.available === true
db473.exec("INSERT INTO mem_owner (id, owner, scope, level, created_at, updated_at) VALUES ('p473main1', 'A', 'workspace', 'fact', 100, 100)")
db473.exec("INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at, private_since) VALUES ('p473lost1', 'A', 'private', 'fact', 200, 200, 200)")
db473.exec("INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at, private_since) VALUES ('p473lost2', 'B', 'private', 'lesson', 150, 250, 150)")
// 主表与隔离账出现同一个 id 时主表优先，不能双算成两条。
db473.exec("INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at, private_since) VALUES ('p473main1', 'Z', 'private', 'fact', 999, 999, 999)")
const cen473 = store473.census()
const ag473 = store473.agents()
eng.trust(ws473)
const engCen473 = eng.census(ws473)
ok(
  ready473 &&
    cen473.total === 3 &&
    cen473.scopes.private === 2 &&
    cen473.scopes.workspace === 1 &&
    cen473.layers.fact === 2 &&
    cen473.layers.lesson === 1 &&
    cen473.owners === 2,
  'P473a census 把隔离账里的 private 计入总数/范围/层/owner 数且同 id 不双算',
  JSON.stringify(cen473),
)
ok(
  ag473.some((one) => one.owner === 'A' && Number(one.n) === 2) &&
    ag473.some((one) => one.owner === 'B' && Number(one.n) === 1) &&
    !ag473.some((one) => one.owner === 'Z'),
  'P473b agents 统计也合并隔离账并主表优先',
  JSON.stringify(ag473),
)
ok(
  engCen473.total === 3 &&
    engCen473.scopes.private === 2 &&
    engCen473.scopes.workspace === 1 &&
    engCen473.agents.some((one) => one.owner === 'B' && Number(one.n) === 1),
  'P473c engine.census 概览接口同样看到隔离账',
  JSON.stringify({ total: engCen473.total, scopes: engCen473.scopes, agents: engCen473.agents }),
)
db473.exec('DROP TABLE mem_owner_lost')
const legacyCen473 = store473.census()
const lostStillGone = !db473.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'mem_owner_lost'").get()
ok(
  legacyCen473.total === 1 && legacyCen473.scopes.workspace === 1 && legacyCen473.owners === 1 && lostStillGone,
  'P473d 老库没有 mem_owner_lost 时只读主表，且 census 不建表',
  JSON.stringify({ total: legacyCen473.total, lostStillGone }),
)
db473.close()

// [local-patch 2026-12-17 P490] private→公开时旧历史清理失败，不能先把可见范围改了把留底露出去
const ws490 = join(home, 'ws-p490-scope')
mkdirSync(join(ws490, '.dsh-meow'), { recursive: true })
await eng.trust(ws490)
const A490 = { cwd: ws490, agentId: 'A', sessionId: 'sa490' }
const B490 = { cwd: ws490, agentId: 'B', sessionId: 'sb490' }
const dbFile490 = join(ws490, '.dsh-meow', 'memory.db')
const sql490 = (q) => {
  const d = new DatabaseSync(dbFile490)
  try { return d.exec(q) } finally { d.close() }
}
const scalar490 = (q) => {
  const d = new DatabaseSync(dbFile490)
  try { return d.prepare(q).get() } finally { d.close() }
}
const w490 = await call('memory_remember', { content: 'P490 私密旧稿口令 OLD490AAA', project: 'p175s', keywords: ['P490历史'], importance: 2, scope: 'private' }, A490)
const id490 = /id=([0-9a-z-]+)/.exec(w490.text)?.[1] ?? ''
await call('memory_update', { id: id490, content: 'P490 当前正文 NEW490BBB' }, A490)
sql490(`CREATE TRIGGER p490_block_rev_delete BEFORE DELETE ON memory_revisions WHEN OLD.memory_id = '${id490}' BEGIN SELECT RAISE(ABORT, 'P490 history scrub blocked'); END`)
const blocked490 = await call('memory_update', { id: id490, scope: 'workspace' }, A490)
const scope490 = scalar490(`SELECT scope FROM mem_owner WHERE id = '${id490}'`)?.scope ?? ''
const bHist490 = await call('memory_read', { id: id490, history: true }, B490)
ok(
  blocked490.text.includes('没清掉') && !blocked490.text.includes('已改成 workspace') && scope490 === 'private',
  'P490a 历史清理失败时不改可见范围',
  JSON.stringify({ text: blocked490.text.slice(0, 240), scope: scope490 }),
)
ok(!bHist490.text.includes('OLD490AAA'), 'P490b 历史清理失败时别人的历史里看不到私密旧稿', bHist490.text.slice(0, 260))
sql490('DROP TRIGGER p490_block_rev_delete')
const retry490 = await call('memory_update', { id: id490, scope: 'workspace' }, A490)
const bAfter490 = await call('memory_read', { id: id490, history: true }, B490)
ok(
  retry490.text.includes('已改成 workspace') &&
    retry490.text.includes('旧版正文已清掉') &&
    !bAfter490.text.includes('OLD490AAA') &&
    bAfter490.text.includes('NEW490BBB'),
  'P490c 留底表恢复后重试公开会清掉 private 旧稿',
  JSON.stringify({ text: retry490.text.slice(0, 260), hist: bAfter490.text.slice(0, 220) }),
)

// [local-patch 2026-12-17 P500] private→公开时复用已读到的 private_since，别让第二次读失败清光公开历史
const ws500 = join(home, 'ws-p500-scope')
mkdirSync(join(ws500, '.dsh-meow'), { recursive: true })
await eng.trust(ws500)
const A500 = { cwd: ws500, agentId: 'A', sessionId: 'sa500' }
const B500 = { cwd: ws500, agentId: 'B', sessionId: 'sb500' }
const wait500 = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const w500 = await call('memory_remember', {
  content: 'P500 公开起点 BASE500', level: 'fact', project: 'p175s', keywords: ['P500历史'], importance: 2, scope: 'workspace',
}, A500)
const id500 = /id=([0-9a-z-]+)/.exec(w500.text)?.[1] ?? ''
await call('memory_update', { id: id500, content: 'P500 公开旧稿 KEEP500AA' }, A500)
await wait500(25)
await call('memory_update', { id: id500, scope: 'private' }, A500)
await wait500(25)
await call('memory_update', { id: id500, content: 'P500 私密草稿 SECRET500BB' }, A500)
await wait500(25)
await call('memory_update', { id: id500, content: 'P500 私密二稿 SECRET500CC' }, A500)
const store500 = ownerStoreFor(A500, () => '.dsh-meow')
const lookup500 = typeof store500.ownerLookup === 'function' ? store500.ownerLookup([id500]) : { map: new Map() }
const since500 = Number(lookup500.map.get(id500)?.private_since ?? 0)
ok(
  since500 > 0,
  'P500b 严格归属查询已经把 private_since 带回来，不用再单独读一次',
  JSON.stringify({ since500, row: lookup500.map.get(id500) ?? null }),
)
const origSince500 = store500.privateSinceOf
store500.privateSinceOf = () => 0
let scoped500 = { ok: false, text: '' }
try {
  scoped500 = await call('memory_update', {
    id: id500, scope: 'workspace', content: 'P500 公开新稿 FINAL500DD',
  }, A500)
} finally {
  store500.privateSinceOf = origSince500
}
const bHist500 = await call('memory_read', { id: id500, history: true }, B500)
ok(
  bHist500.text.includes('BASE500') && !bHist500.text.includes('SECRET500BB') && !bHist500.text.includes('SECRET500CC'),
  'P500a 第二次读 private_since 变成 0 时，private 前的公开历史要留着、private 草稿要清掉',
  JSON.stringify({ scoped: scoped500.text.slice(0, 180), hist: bHist500.text.slice(0, 280) }),
)

const failed = results.filter((one) => !one.cond)
for (const one of results) console.log(`${one.cond ? 'PASS' : 'FAIL'} ${one.name}${one.cond || one.extra === '' ? '' : `  <-- ${one.extra}`}`)
await eng.close()
if (failed.length > 0) {
  console.log(`\nFAILURES: ${failed.length}`)
  process.exit(1)
}
console.log(`\nALL PASS — ${results.length} passed`)
