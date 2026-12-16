/**
 * P169：自己的库还没建出来时，引擎也得算可见性。
 *
 * 病：`createMacroEngine().call()` 里 `const visibility = before ? buildVisibility(...) : null`，
 * `before` 是 null（本工作区还没有 memory.db）时整份可见性被丢掉。星图索引所有工作区，
 * `nebula_recall` 默认跨库扩散——于是新工作区里的第一次检索会把别的工作区里 private
 * 条目顺着扩散原样印出来（实测 hidden 在 bridge 那一层是 undefined）。
 *
 * 判据分两层：
 *  - 行为层：`buildVisibility` 自己容得下空 store（own 收成空集），extraHidden 照样生效；
 *  - 结构层：引擎不再用 `before` 当开关，makeExec 无条件带上 visibility。
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { at } from './_root.mjs'

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ` — ${detail}`}`)
}

const { buildVisibility, createOwnerStore } = await import(pathToFileURL(at('lib', 'core', 'owner.js')).href)
const { foreignPrivateIds, clearForeignPrivateCache } = await import(pathToFileURL(at('lib', 'core', 'foreign-private.js')).href)
const { visibilityFor } = await import(pathToFileURL(at('lib', 'macro', 'visibility.js')).href)

const foreignId = '0mxp169aa-11112222333344445555'
const vis = buildVisibility(null, 'B', [foreignId])
check('A1 没有本工作区库时，别处 private 仍进 hidden', vis.hidden instanceof Set && vis.hidden.has(foreignId), `hidden=${vis.hidden?.size}`)
check('A2 hidden 是空集合而不是 null', buildVisibility(null, 'B', []).hidden instanceof Set && buildVisibility(null, 'B', []).hidden.size === 0)
check('A3 scopes 是空 Map（三段召回不会因此崩）', buildVisibility(null, 'B', []).scopes instanceof Map)
check('A4 self 仍按调用方记账', vis.self === 'B', vis.self)

const src = readFileSync(at('lib', 'core', 'engine.js'), 'utf8')
check('B1 引擎无条件构建可见性', /const visibility = buildVisibility\(before, selfId, foreignPrivateIds\(/.test(src))
check('B2 不再用 before 当开关', !/const visibility = before\s*\n\s*\? buildVisibility/.test(src))
check('B3 makeExec 带上 visibility', /const exec = makeExec\(\{ \.\.\.execOptions, cwd, visibility \}\)/.test(src))
check('B4 补丁标了 P169', /\[local-patch 2026-12-14 P169\]/.test(src))

const home = mkdtempSync(join(tmpdir(), 'p169-home-'))
const wsA = mkdtempSync(join(tmpdir(), 'p169-a-'))
const wsB = mkdtempSync(join(tmpdir(), 'p169-b-'))
mkdirSync(join(home, 'storages'), { recursive: true })
writeFileSync(join(home, 'storages', 'workspace.json'), JSON.stringify({ tables: { workspaces: { a: { path: wsA }, b: { path: wsB } } } }))
mkdirSync(join(wsA, '.dsh-meow'), { recursive: true })
const dbA = new DatabaseSync(join(wsA, '.dsh-meow', 'memory.db'))
dbA.exec("CREATE TABLE mem_owner (id TEXT PRIMARY KEY, owner TEXT, scope TEXT, level TEXT, editor TEXT, updated_at INTEGER)")
dbA.prepare("INSERT INTO mem_owner (id, owner, scope, level) VALUES (?, 'A', 'private', 'fact')").run(foreignId)
dbA.close()
clearForeignPrivateCache()
const fromB = foreignPrivateIds({ home, cwd: wsB, meowDir: '.dsh-meow', fresh: true })
check('C1 B 视角读得到 A 的 private', fromB.includes(foreignId), fromB.join(','))
const fromA = foreignPrivateIds({ home, cwd: wsA, meowDir: '.dsh-meow', fresh: true })
check('C2 自己的库不算「别处」', !fromA.includes(foreignId))
const oldHome = process.env.DSH_HOME
process.env.DSH_HOME = home
const execB = { agent: { id: 'B', session: { header: { cwd: wsB } } }, cwd: wsB }
const visB = visibilityFor(execB, () => '.dsh-meow')
check(
  'D1 本工作区还没有库，插件可见性仍带上别处 private',
  visB?.visibility?.hidden instanceof Set && visB.visibility.hidden.has(foreignId),
  `hidden=${visB?.visibility?.hidden?.size}`,
)
const oldScopes = new Map([['kept', 'workspace']])
const visMerged = visibilityFor(
  { ...execB, visibility: { hidden: new Set(['old-hidden']), scopes: oldScopes } },
  () => '.dsh-meow',
)
check(
  'D2 本区无库时，已有 hidden/scopes 只做并集、不丢',
  visMerged?.visibility?.hidden?.has(foreignId) &&
    visMerged.visibility.hidden.has('old-hidden') &&
    visMerged.visibility.scopes === oldScopes,
  `hidden=${visMerged?.visibility?.hidden?.size}`,
)
if (oldHome === undefined) delete process.env.DSH_HOME
else process.env.DSH_HOME = oldHome
writeFileSync(join(home, 'storages', 'workspace.json'), '{bad json')
clearForeignPrivateCache()
let noThrow = true
try {
  noThrow = foreignPrivateIds({ home, cwd: wsB, meowDir: '.dsh-meow', fresh: true }).length === 0
} catch {
  noThrow = false
}
check('C3 注册表坏了退回空名单，不抛错', noThrow)

let createCalls = 0
const flakyDb = {
  exec(sql) {
    if (/CREATE TABLE IF NOT EXISTS mem_owner\b/.test(String(sql))) {
      createCalls += 1
      if (createCalls === 1) throw new Error('database is locked')
    }
  },
  p() {
    return () => ({ get: () => undefined, all: () => [], run: () => ({ changes: 0 }) })
  },
}
let fakeNow = 1000
const flakyStore = createOwnerStore(flakyDb, { clock: () => fakeNow, retryMs: 2000 })
const firstOk = flakyStore.available
const earlyOk = flakyStore.available
fakeNow += 2000
const laterOk = flakyStore.available
check(
  'E1 归属账建表失败只冷却重试，不永久失效',
  firstOk === false && earlyOk === false && laterOk === true && createCalls === 2,
  `first=${firstOk} early=${earlyOk} later=${laterOk} calls=${createCalls}`,
)

const p466Private = '0mxp466aa-11112222333344445555'
const p466Public = '0mxp466bb-66667777888899990000'
let p466Fail = false
const p466Db = {
  exec() {},
  p(sql) {
    const s = String(sql)
    return {
      all() {
        if (p466Fail) throw new Error('database is locked')
        if (s.includes('WHERE scope')) return [{ id: p466Private }]
        if (s.includes('SELECT id, scope FROM mem_owner')) {
          return [
            { id: p466Private, scope: 'private' },
            { id: p466Public, scope: 'workspace' },
          ]
        }
        return []
      },
      get() {
        return undefined
      },
      run() {
        return { changes: 0 }
      },
    }
  },
}
const p466Store = createOwnerStore(p466Db)
const p466HiddenBefore = p466Store.hiddenFor('B')
const p466ScopesBefore = p466Store.scopeMapFor()
p466Fail = true
const p466HiddenAfter = p466Store.hiddenFor('B')
const p466ScopesAfter = p466Store.scopeMapFor()
check(
  'F1 hiddenFor 读失败保留上次成功的 hidden，不把已有 private 放出来',
  p466HiddenBefore.has(p466Private) && p466HiddenAfter.has(p466Private),
  `before=${p466HiddenBefore.size} after=${p466HiddenAfter.size}`,
)
check(
  'F2 scopeMapFor 读失败保留上次成功的 scope 表',
  p466ScopesBefore.get(p466Private) === 'private' &&
    p466ScopesAfter.get(p466Private) === 'private' &&
    p466ScopesAfter.get(p466Public) === 'workspace',
  `before=${p466ScopesBefore.size} after=${p466ScopesAfter.size}`,
)

// P477：建索引失败不能拖垮整张归属账；ensureTable 失败时 private 仍要尝试写隔离账。
const dir477 = mkdtempSync(join(tmpdir(), 'p477-'))
const db477 = new DatabaseSync(join(dir477, 'memory.db'))
db477.exec('CREATE TABLE mem_owner_owner (x TEXT)')
db477.exec('CREATE TABLE mem_owner (id TEXT PRIMARY KEY, owner TEXT, scope TEXT, visibility TEXT, level TEXT, last_editor TEXT, created_at INTEGER, updated_at INTEGER, private_since INTEGER)')
const store477 = createOwnerStore(db477, { retryMs: 0 })
const ready477 = store477.available
const rec477 = store477.record('p477private1', { owner: 'A', level: 'fact', scope: 'private' })
const hidden477 = store477.hiddenFor('B')
const look477 = store477.ownerLookup(['p477private1'])
check(
  'P477a 索引名被旧对象占用时归属账仍可用，private 照常隐藏',
  ready477 === true && rec477 === true && hidden477.has('p477private1') && look477.map.get('p477private1')?.scope === 'private',
  `ready=${ready477} rec=${rec477} hidden=${hidden477.has('p477private1')} scope=${look477.map.get('p477private1')?.scope}`,
)
db477.close()

let p477Exec = 0
const p477LostRows = []
const p477Db = {
  exec(sql) {
    if (/CREATE TABLE IF NOT EXISTS mem_owner\b/.test(String(sql))) {
      p477Exec += 1
      if (p477Exec === 1) throw new Error('database is locked')
    }
  },
  p(sql) {
    const s = String(sql)
    return {
      get() { return undefined },
      all() { return [] },
      run(...args) {
        if (s.includes('INSERT INTO mem_owner_lost')) {
          p477LostRows.push({ id: args[0], owner: args[1], scope: args[2], level: args[3], since: args[6] })
        }
        return { changes: 1 }
      },
    }
  },
}
const store477b = createOwnerStore(p477Db, { clock: () => 1000, retryMs: 2000 })
const rec477b = store477b.record('p477lost1', { owner: 'A', level: 'fact', scope: 'private' })
check(
  'P477b ensureTable 失败时仍尝试把 private 写进隔离账',
  rec477b === false && p477LostRows.length === 1 && p477LostRows[0]?.scope === 'private',
  `rec=${rec477b} lost=${p477LostRows.length}`,
)

// P476：主表优先——主表已有 workspace/global 行时，残留的隔离账 private 不能继续挡人。
const dir476 = mkdtempSync(join(tmpdir(), 'p476-'))
const db476 = new DatabaseSync(join(dir476, 'memory.db'))
const store476 = createOwnerStore(db476)
const ready476 = store476.available
db476.exec("INSERT INTO mem_owner (id, owner, scope, visibility, level, created_at, updated_at, private_since) VALUES ('p476shared','A','workspace','workspace','fact',1,1,NULL)")
db476.exec("INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at, private_since) VALUES ('p476shared','A','private','fact',1,1,1)")
const hidden476 = store476.hiddenFor('B')
const scopes476 = store476.scopeMapFor()
const look476 = store476.ownerLookup(['p476shared'])
check(
  'P476a hiddenFor/scopeMap/ownerLookup 都以主表为准，不被残留隔离行遮住',
  ready476 &&
    hidden476.has('p476shared') === false &&
    scopes476.get('p476shared') === 'workspace' &&
    look476.ok === true &&
    look476.map.get('p476shared')?.scope === 'workspace',
  `hidden=${hidden476.has('p476shared')} scope=${scopes476.get('p476shared')} lookup=${look476.map.get('p476shared')?.scope}`,
)
db476.close()

// P503：隔离账也要记真正的 last_editor，touch 不能对不存在/只在隔离账的行假装成功
const dir503 = mkdtempSync(join(tmpdir(), 'p503-'))
const db503 = new DatabaseSync(join(dir503, 'memory.db'))
db503.exec('CREATE TABLE mem_owner_lost (id TEXT PRIMARY KEY, owner TEXT, scope TEXT, level TEXT, created_at INTEGER, updated_at INTEGER, private_since INTEGER)')
db503.exec("INSERT INTO mem_owner_lost (id, owner, scope, level, created_at, updated_at, private_since) VALUES ('p503lost1','A','private','fact',1,1,1)")
const store503 = createOwnerStore(db503)
const ready503 = store503.available
const touched503 = store503.touch('p503lost1', { editor: 'B' })
const look503 = store503.ownerLookup(['p503lost1'])
let row503 = null
try {
  row503 = db503.prepare('SELECT last_editor, updated_at FROM mem_owner_lost WHERE id = ?').get('p503lost1')
} catch { /* 修前老隔离账还没有 last_editor 列 */ }
check(
  'P503a 隔离账老表补 last_editor 列并回填 owner；touch 更新真正最后编辑者',
  ready503 === true && touched503 === true && look503.map.get('p503lost1')?.last_editor === 'B' && row503?.last_editor === 'B',
  `ready=${ready503} touched=${touched503} editor=${look503.map.get('p503lost1')?.last_editor} row=${row503?.last_editor}`,
)
const touchedMissing503 = store503.touch('p503nope', { editor: 'B' })
check(
  'P503b touch 找不到归属行时返回 false，不假装记下',
  touchedMissing503 === false,
  `touched=${touchedMissing503}`,
)
db503.close()

const failed = results.filter((one) => !one.ok)
console.log(`\n${failed.length === 0 ? 'ALL PASS' : 'FAILURES'} — ${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length === 0 ? 0 : 1)
