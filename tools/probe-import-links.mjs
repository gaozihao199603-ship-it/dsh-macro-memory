import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

let pass = 0
const fails = []
const ok = (cond, name, extra = '') => {
  if (cond) { pass += 1; console.log('PASS ' + name) }
  else { fails.push(name); console.log('FAIL ' + name + (extra ? ' ' + extra : '')) }
}

const home = mkdtempSync(join(tmpdir(), 'probe-links-'))
process.env.DSH_HOME = home
const ws = mkdtempSync(join(tmpdir(), 'probe-links-ws-'))
const P = await import(pathToFileURL(join(root, 'lib', 'macro', 'portability.js')).href)

const sidecar = join(home, 'memory-nebula', 'nebula.db')
mkdirSync(join(home, 'memory-nebula'), { recursive: true })
const mk = new DatabaseSync(sidecar)
mk.exec('CREATE TABLE links (id TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, note TEXT, created_at INTEGER, updated_at INTEGER)')
mk.close()

const line = (o) => JSON.stringify(o)
const doImport = (objs) => {
  const text = objs.map(line).join('\n') + '\n'
  const dry = P.importJsonl({ workspace: ws, text, dryRun: true })
  const real = P.importJsonl({ workspace: ws, text, dryRun: false, apply: dry.stamp })
  ok(real.status === 'imported', '前置：导入成功（' + objs.length + ' 条）', JSON.stringify({ status: real.status, why: real.why, invalid: real.invalid?.slice(0, 2) }))
  return real
}
const edgeRows = () => {
  const db = new DatabaseSync(sidecar)
  const rows = db.prepare('SELECT a, b FROM links').all().map((r) => ({ a: String(r.a), b: String(r.b) }))
  db.close()
  return rows
}

// J1 对面是库里已有的记忆：跨文件也要接上
doImport([{ level: 'fact', id: 'p121aaaa-0001', content: 'P121 夹具甲：库里已有的那一端', keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 }])
const r1 = doImport([{ level: 'fact', id: 'p121bbbb-0002', content: 'P121 夹具乙：链到甲', links: ['p121aaaa-0001'], keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 }])
ok(r1.links === 1 && r1.linkFromLibrary === 1, 'J1 对端在库里也要接上，并说清是「库内已有」', JSON.stringify({ links: r1.links, fromLib: r1.linkFromLibrary }))
ok(edgeRows().some((e) => e.a.includes('p121bbbb-0002') || e.b.includes('p121bbbb-0002')), 'J1b 边真的写进 star map sidecar', JSON.stringify(edgeRows().slice(0, 2)))

// J2 对端哪儿都没有：不许静默丢弃
const r2 = doImport([{ level: 'fact', id: 'p121cccc-0003', content: 'P121 夹具丙：链到不存在的 id', links: ['nope-zzzzzz'], keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 }])
ok(r2.links === 0 && Array.isArray(r2.linkMissing) && r2.linkMissing.length === 1 && r2.linkMissing[0].peer === 'nope-zzzzzz', 'J2 接不上的边进回执而不是消失', JSON.stringify(r2.linkMissing))

// J3 自指
const r3 = doImport([{ level: 'fact', id: 'p121dddd-0004', content: 'P121 夹具丁：连自己', links: ['p121dddd-0004'], keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 }])
ok(r3.links === 0 && r3.linkSelfSkipped === 1, 'J3 自指的连线被跳过并计数', JSON.stringify({ links: r3.links, self: r3.linkSelfSkipped }))

// J4 同一对出现两次（两端互相 links）：只写一条边
const r4 = doImport([
  { level: 'fact', id: 'p121ffff-0005', content: 'P121 夹具戊：链到己', links: ['p121gggg-0006'], keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 },
  { level: 'fact', id: 'p121gggg-0006', content: 'P121 夹具己：链到戊', links: ['p121ffff-0005'], keywords: ['k9', 'k10', 'k11', 'k12', 'k13', 'k14', 'k15', 'k16'], importance: 2 },
])
ok(r4.links === 1 && r4.linkDuplicates === 1, 'J4 同一对边只写一次，重复的计数', JSON.stringify({ links: r4.links, dup: r4.linkDuplicates }))

// J5 导出：另一端不在导出范围时要说丢了几条（lesson 连到 fact，只导 fact 时这条边就该算丢掉）
doImport([{ level: 'lesson', id: 'p121iiii-0008', content: 'P121 夹具辛：lesson 连到 fact 甲', links: ['p121aaaa-0001'], keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 }])
const onlyFact = P.exportMemories({ workspace: ws, format: 'jsonl', levels: ['fact'] })
const all = P.exportMemories({ workspace: ws, format: 'jsonl' })
ok(onlyFact.linkDropped >= 0 && onlyFact.linkDropped > all.linkDropped, 'J5 只导出一层时丢掉的边比全导多，且数量出现在回执里', JSON.stringify({ only: onlyFact.linkDropped, all: all.linkDropped }))

// J6 sidecar 坏了：导入照旧成功，但要说清连线没写进去
const boom = mkdtempSync(join(tmpdir(), 'probe-links-bad-'))
writeFileSync(join(boom, 'memory-nebula-placeholder'), '', 'utf8')
mkdirSync(join(boom, 'memory-nebula'), { recursive: true })
writeFileSync(join(boom, 'memory-nebula', 'nebula.db'), 'not a database', 'utf8')
const r6 = P.importJsonl({ workspace: boom, text: line({ level: 'fact', id: 'p121hhhh-0007', content: 'P121 夹具庚：坏 sidecar', links: [], keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 }) + '\n', dryRun: false, apply: P.importStamp({ text: line({ level: 'fact', id: 'p121hhhh-0007', content: 'P121 夹具庚：坏 sidecar', links: [], keywords: ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'], importance: 2 }) + '\n', dbPath: P.portableDbPath({ workspace: boom }) }) })
ok(r6.status === 'imported', 'J6 坏 sidecar 不该让整批导入失败', JSON.stringify({ status: r6.status, why: r6.why }))

for (const d of [ws, home, boom]) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
console.log(fails.length === 0 ? 'ALL PASS' : 'FAILURES: ' + fails.length)
if (fails.length !== 0) process.exitCode = 1
