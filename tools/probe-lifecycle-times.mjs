import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root, at } from './_root.mjs'

const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const Meow = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)

const tmp = mkdtempSync(join(tmpdir(), 'probe-lifecycle-'))
const home = join(tmp, 'home')
const ws = join(tmp, 'ws')
process.env.DSH_HOME = home

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) {
    pass += 1
    console.log(`PASS ${name}`)
  } else {
    fail += 1
    console.log(`FAIL ${name}${extra ? ` — ${extra}` : ''}`)
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)

const dbOf = () => Meow.getDb(ws, '.dsh-meow').db
const rowOf = (id) => dbOf().prepare('SELECT id, status, created_at, updated_at FROM fact WHERE id = ?').get(id)

// L1 写入：两个时间都是「现在」
const before = Date.now()
const made = await eng.call('memory_remember', { content: 'P163 F4 生命周期时间夹具：写入时刻。', scope: 'workspace', project: '生命周期', keywords: ['P163', 'F4', '时间'], importance: 2 }, { cwd: ws })
const id = (/id=\s*([0-9a-z][0-9a-z-]+)/.exec(String(made?.text ?? made)) ?? [])[1] ?? (/memory_remember:\s*([^\s]+)/.exec(String(made?.text ?? made)) ?? [])[1]
if (!id) {
  console.log('  FAIL L0 夹具没写出条目 —', String(made?.text ?? made).slice(0, 200))
  process.exit(1)
}
const r1 = rowOf(id)
ok('L1 新建条目 created_at / updated_at 都是写入时刻（相差 < 3s）', r1 && Math.abs(Number(r1.created_at) - Number(r1.updated_at)) < 3000 && Number(r1.created_at) >= before - 1000, JSON.stringify(r1))

// L2 改正文：created_at 不动，updated_at 前进
await sleep(40)
const upd = await eng.call('memory_update', { id, content: 'P163 F4 生命周期时间夹具：改过一次。' }, { cwd: ws })
const r2 = rowOf(id)
ok('L2 改正文后 created_at 不变、updated_at 变大', r2 && Number(r2.created_at) === Number(r1.created_at) && Number(r2.updated_at) > Number(r1.updated_at), `${JSON.stringify(r1)} -> ${JSON.stringify(r2)}`)

// L3 封存时间只许往前推：给一个更早的 T 不许把 updated_at 拉回去
const past = Number(r1.created_at) - 60_000
dbOf().prepare('UPDATE fact SET source_session = ? WHERE id = ?').run('sess-l3', id)
Meow.getDb(ws, '.dsh-meow').stampDream('sess-l3', past)
const r3 = rowOf(id)
ok('L3 stampDream 给更早的时间不把 updated_at 拉回去', Number(r3.updated_at) === Number(r2.updated_at), JSON.stringify(r3))

// L4 封存时间往前推：T 更晚时 updated_at 跟到 T
const future = Number(r2.updated_at) + 120_000
Meow.getDb(ws, '.dsh-meow').stampDream('sess-l3', future)
const r4 = rowOf(id)
ok('L4 stampDream 给更晚的 T 时 updated_at = T', Number(r4.updated_at) === future, JSON.stringify(r4))

// L5 到期提醒是旁表：不改 status、不改两个时间
await sleep(30)
const exp = await eng.call('memory_update', { id, expires_hint: '2026-12-31' }, { cwd: ws })
const r5 = rowOf(id)
const e5 = dbOf().prepare('SELECT expires_at FROM memory_expiry WHERE memory_id = ?').get(id)
ok('L5 只记到期提醒时 status 与两个时间都不变', r5 && r5.status === r4.status && Number(r5.updated_at) === Number(r4.updated_at) && Number(r5.created_at) === Number(r4.created_at), JSON.stringify(r5))
ok('L5b 到期时间另存 memory_expiry（不动正文行）', Boolean(e5 && Number(e5.expires_at) > 0), JSON.stringify(e5))

// L6 回退上一版：正文回来，created_at 仍是写入时刻，updated_at 是这次回退的时刻
await sleep(30)
const rev = await eng.call('memory_update', { id, restore: 1 }, { cwd: ws })
const r6 = rowOf(id)
const now6 = Date.now()
ok('L6 restore 回退正文后 created_at 不变、updated_at = 回退时刻', r6 && Number(r6.created_at) === Number(r1.created_at) && Number(r6.updated_at) >= now6 - 3000 && Number(r6.updated_at) <= now6 + 3000, `${JSON.stringify(r6)}`)
const c6 = dbOf().prepare('SELECT content FROM fact WHERE id = ?').get(id)
ok('L6b 回退真的换回了写入时那一版正文', /写入时刻/.test(String(c6?.content ?? '')) && !/改过一次/.test(String(c6?.content ?? '')), String(c6?.content ?? '').slice(0, 80))

// L7 文档契约：三种时间与 status 的分工写在同一处
const { readFileSync } = await import('node:fs')
const doc = readFileSync(join(root, 'docs', 'LIFECYCLE.md'), 'utf8')
ok('L7 docs/LIFECYCLE.md 写明三种时间', /created_at/.test(doc) && /updated_at/.test(doc) && /expires/.test(doc))
ok('L7b 文档写明封存只往前推', /MAX|不回退|往前推/.test(doc))
ok('L7c 文档写明到期提醒不改 status', /不改.*status|status.*不变/.test(doc))

try {
  rmSync(tmp, { recursive: true, force: true })
} catch {
  // Windows 上库句柄未关时删不掉临时目录；探针结果不依赖清理成功
}
console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
