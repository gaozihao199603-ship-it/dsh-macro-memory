/**
 * 蓝图发布 → 时间版本账 探针。
 *
 * 病：蓝图是第二个往 meow 主表写正文的人，但它只写 memory_revisions、不写 memory_validity，
 * 于是 memory_search(as_of=…) 看不到这次发布——从没被工具改过的条目退回「当前正文」，
 * 被工具改过的条目开放区间还停在旧正文。
 *
 * 全程在临时目录里跑：真引擎 + 真蓝图发布，不碰任何真实工作区。
 * 运行：node tools/probe-blueprint-validity.mjs
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'nebula-validity-'))
const home = join(tmp, 'home')
const ws = join(tmp, 'ws')
mkdirSync(home, { recursive: true })
mkdirSync(ws, { recursive: true })
process.env.DSH_HOME = home

let passed = 0
async function ok(name, fn) {
  try {
    await fn()
  } catch (err) {
    console.log('FAIL ' + name + ' — ' + (err?.message || err))
    throw err
  }
  passed += 1
  console.log('PASS ' + name)
}

// 每次写入之后让时钟走一格：版本区间按毫秒切，同毫秒会让「之前/之后」分不开。
const tick = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3)

const eng = await (async () => {
  const mod = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
  return mod.createMacroEngine({
    dataDir: join(tmp, 'data'),
    homeDir: home,
    projectDir: '.dsh-meow',
    meow: { autoMigrate: false },
  })
})()
eng.trust(ws)
const exec = { cwd: ws, agentId: 'probe', sessionId: 'p74' }
// 先把库建出来（引擎是按需建库的）：蓝图发布要求工作区里已经有 memory.db。
await eng.call(
  'memory_remember',
  {
    content: '版本账探针：先造一条无关记忆，让工作区的七层表和库都建出来。',
    level: 'fact',
    project: 'demo',
    importance: 1,
    keywords: ['版本账探针', '工作区', '七层表', '建库', '无关记忆', '夹具', '前置条件', '探针环境'],
  },
  exec,
)

const blueprint = await import(pathToFileURL(at('vendor', 'dsh-memory-nebula', 'lib', 'host', 'blueprint.js')).href)
const { DatabaseSync } = await import('node:sqlite')
const dbFile = join(ws, '.dsh-meow', 'memory.db')

function openDb() {
  return new DatabaseSync(dbFile, { readOnly: true })
}
function validityRows(memoryId) {
  const db = openDb()
  try {
    const there = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memory_validity'")
      .get()?.name
    if (!there) return []
    return db
      .prepare('SELECT valid_from, valid_until, doc, reason FROM memory_validity WHERE memory_id = ? ORDER BY valid_from ASC, id ASC')
      .all(String(memoryId))
      .map((row) => ({ ...row, doc: JSON.parse(String(row.doc)) }))
  } finally {
    db.close()
  }
}
function memoryRow(memoryId) {
  const db = openDb()
  try {
    return db.prepare('SELECT * FROM fact WHERE id = ?').get(String(memoryId))
  } finally {
    db.close()
  }
}
async function searchAt(ms) {
  const res = await eng.call(
    'memory_search',
    { query: '发布窗口', as_of: new Date(ms).toISOString(), k: 5, content_max: 400 },
    exec,
  )
  return String(res?.text ?? res?.content ?? '')
}

const V1 = '蓝鲸把发布窗口定在周四上午十点，回滚由我负责。'
const V2 = '蓝鲸把发布窗口挪到周五下午三点，回滚改由值班同学负责。'
const V3 = '蓝鲸把发布窗口挪到下周一上午九点，回滚演练提前一天做。'
const V4 = '蓝鲸把发布窗口定在下周三下午两点，回滚演练当天上午做。'

const bp = blueprint.createBlueprint({ title: '版本账探针', project: 'demo', workspace: ws })
const bpId = bp.blueprint.id
const node = blueprint.upsertNode(bpId, { title: '发布窗口', content: V1, level: 'fact', project: 'demo' }).nodes[0]
blueprint.publishBlueprint(bpId)
tick()
const memoryId = blueprint.getBlueprint(bpId).nodes.find((n) => n.id === node.id).memoryId
const t1 = Number(memoryRow(memoryId).created_at)

await ok('B1 首次发布建出记忆，且还没有版本账（创建由 created_at 兜底）', () => {
  assert.ok(memoryId, '发布后节点应当带上 memoryId')
  assert.equal(memoryRow(memoryId).content, V1)
  assert.equal(validityRows(memoryId).length, 0, '首次创建不该凭空造版本行')
})

// 第二次发布：改正文 → 应当是 baseline(旧) + blueprint(新) 两段
blueprint.upsertNode(bpId, { id: node.id, content: V2 })
blueprint.publishBlueprint(bpId)
tick()
const rowsAfterFirstEdit = validityRows(memoryId)
const t2 = Number(rowsAfterFirstEdit.find((r) => r.reason === 'blueprint')?.valid_from)

await ok('B2 蓝图改正文后补出两段版本账（baseline + blueprint）', () => {
  assert.equal(memoryRow(memoryId).content, V2)
  assert.equal(rowsAfterFirstEdit.length, 2, JSON.stringify(rowsAfterFirstEdit.map((r) => r.reason)))
  assert.equal(rowsAfterFirstEdit[0].reason, 'baseline')
  assert.equal(rowsAfterFirstEdit[1].reason, 'blueprint')
  assert.equal(rowsAfterFirstEdit[0].doc.content, V1, 'baseline 必须是改动前那一行')
  assert.equal(rowsAfterFirstEdit[1].doc.content, V2)
})

await ok('B3 版本区间首尾相接：baseline.valid_until === blueprint.valid_from', () => {
  assert.ok(t2 > t1, `两次写入的时间戳必须拉开（t1=${t1} t2=${t2}）`)
  assert.equal(Number(rowsAfterFirstEdit[0].valid_until), t2)
  assert.equal(rowsAfterFirstEdit[1].valid_until, null)
  assert.equal(Number(rowsAfterFirstEdit[0].valid_from), t1, 'baseline 从创建时刻算起')
})

await ok('B4 as_of 发布之前读到旧正文', async () => {
  const text = await searchAt(t1 + 1)
  assert.match(text, /周四上午十点/, text.slice(0, 300))
  assert.doesNotMatch(text, /周五下午三点/, text.slice(0, 300))
})

await ok('B5 as_of 发布之后读到新正文', async () => {
  const text = await searchAt(t2 + 1)
  assert.match(text, /周五下午三点/, text.slice(0, 300))
  assert.doesNotMatch(text, /周四上午十点/, text.slice(0, 300))
})

// 工具改一次（走 meow 的 db.update），蓝图再改一次：两条写者都要接得上
await eng.call('memory_update', { id: memoryId, content: V3 }, exec)
tick()
const t3 = Number(validityRows(memoryId).find((r) => String(r.doc.content) === V3)?.valid_from)

await ok('B6 工具改过之后，蓝图发布仍能闭合开放区间并开新版', async () => {
  assert.ok(t3 > t2, `工具改动的时间戳要晚于上一次发布（t2=${t2} t3=${t3}）`)
  const text = await searchAt(t3 + 1)
  assert.match(text, /下周一上午九点/, text.slice(0, 300))
  assert.doesNotMatch(text, /周五下午三点/, text.slice(0, 300))
})

blueprint.upsertNode(bpId, { id: node.id, content: V4 })
blueprint.publishBlueprint(bpId)
tick()
const rowsAfterSecondEdit = validityRows(memoryId)
const t4 = Number(rowsAfterSecondEdit.filter((r) => r.reason === 'blueprint').at(-1)?.valid_from)

await ok('B7 第二次蓝图发布只闭合上一版、不重写 baseline', () => {
  assert.equal(memoryRow(memoryId).content, V4)
  assert.equal(rowsAfterSecondEdit.length, 4, JSON.stringify(rowsAfterSecondEdit.map((r) => `${r.reason}:${r.doc.content.slice(0, 6)}`)))
  assert.equal(rowsAfterSecondEdit.filter((r) => r.reason === 'baseline').length, 1, 'baseline 只补一次')
  assert.equal(rowsAfterSecondEdit.filter((r) => r.valid_until === null).length, 1, '同时只能有一段开放区间')
})

await ok('B8 as_of 三个时间点各读到各的版本', async () => {
  assert.match(await searchAt(t2 + 1), /周五下午三点/)
  assert.match(await searchAt(t3 + 1), /下周一上午九点/)
  const latest = await searchAt(t4 + 1)
  assert.match(latest, /下周三下午两点/, latest.slice(0, 300))
  assert.doesNotMatch(latest, /下周一上午九点/, latest.slice(0, 300))
})

await ok('B9 正文没改就再发布一次，不多记一版', () => {
  blueprint.publishBlueprint(bpId)
  assert.equal(validityRows(memoryId).length, rowsAfterSecondEdit.length, '同一份正文重发不该产生新的版本区间')
})

eng.close?.()
console.log(`\nALL PASS ${passed}/${passed}`)
