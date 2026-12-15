import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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

const home = mkdtempSync(join(tmpdir(), 'probe-rev-warn-'))
const ws = join(home, 'ws')
mkdirSync(join(ws, '.dsh-meow'), { recursive: true })
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ dataDir: join(home, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const exec = { cwd: ws, agentId: 'revtest', sessionId: 's1' }
const call = async (name, args) => String((await eng.call(name, args, exec))?.text ?? '')
const remember = (content) => call('memory_remember', { content, project: 'revWarn', keywords: ['留底', '退版', '探针'], importance: 2 })
const idOf = (text) => (String(text).match(/\b[0-9a-z][0-9a-z-]{20,}\b/i) ?? [''])[0]

const first = await remember('P151 留底失败：旧正文要能退，回执要说清退路没了')
const id = idOf(first)
ok(id !== '', 'W0 夹具写入并拿到 id', first.slice(0, 120))

const db = new DatabaseSync(join(ws, '.dsh-meow', 'memory.db'))
db.exec('DROP TABLE IF EXISTS memory_revisions')
// 缺 saved_at 列：ensureRevisionTable 的 CREATE IF NOT EXISTS 不会改它，INSERT 必然失败。
db.exec('CREATE TABLE memory_revisions (id INTEGER PRIMARY KEY AUTOINCREMENT, memory_id TEXT, level TEXT, title TEXT, content TEXT, reason TEXT)')
db.close()

const broken = await call('memory_update', { id, content: 'P151 改后正文：留底表坏了这一版' })
ok(broken.includes('没留成底'), 'W1 留底失败必须当场说「没留成底」', broken.slice(-260))
ok(broken.includes('退不回上一版'), 'W2 并说清这条现在退不回去', broken.slice(-260))
ok(!broken.includes('🕘 改之前那一版留底了'), 'W3 不许同时声称「留底了」', broken.slice(-260))

const back = await call('memory_update', { id, restore: 1 })
ok(back.includes('没有第 1 版可退') || back.includes('只留了 0 版底'), 'W4 restore:1 真没有可退的版本', back)

const ws2 = join(home, 'ws2')
mkdirSync(join(ws2, '.dsh-meow'), { recursive: true })
const exec2 = { cwd: ws2, agentId: 'revtest', sessionId: 's2' }
await eng.trust(ws2)
const okText = String((await eng.call('memory_remember', { content: 'P151 正对照：留底正常时不许报警', project: 'revWarn', keywords: ['正对照', '留底'], importance: 2 }, exec2))?.text ?? '')
const id2 = idOf(okText)
const good = String((await eng.call('memory_update', { id: id2, content: 'P151 正对照：改完仍能退' }, exec2))?.text ?? '')
ok(good.includes('留底了') && !good.includes('没留成底'), 'W5 正对照：留底成功照旧说「留底了」', good.slice(-200))

// ── [local-patch 2026-12-15 P309] patch 错误回执引用 find 时静默切到 40 字 ──
{
  const REV = await import(pathToFileURL(join(root, 'lib', 'macro', 'revisions.js')).href)
  const longFind = `一二三四五六七八九十${'甲'.repeat(50)}`
  if (longFind.length !== 60) throw new Error(`P309 夹具长度 ${longFind.length}`)
  const miss = REV.applyPatches('正文里没有这段话。', [{ find: longFind, replace: 'x' }])
  ok(
    !miss.ok && miss.why.includes('…（共 60 字）') && !miss.why.includes(longFind),
    'P309a 找不到时引用 60 字 find 要带省略号与总长',
    miss.why,
  )
  const repeatBody = `前缀${'乙'.repeat(120)}后缀`
  const repeatFind = '乙'.repeat(50)
  const many = REV.applyPatches(repeatBody, [{ find: repeatFind, replace: 'x' }])
  ok(
    !many.ok && many.why.includes('…（共 50 字）') && many.why.includes('出现了 2 次'),
    'P309b 出现多次时引用 50 字 find 要带省略号与总长',
    many.why,
  )
  const exactFind = '的'.repeat(40)
  const exact = REV.applyPatches(`${exactFind}${exactFind}${exactFind}`, [{ find: exactFind, replace: 'x' }])
  ok(
    !exact.ok && exact.why.includes(exactFind) && !exact.why.includes('…（共'),
    'P309c 正对照：恰好 40 字不截断、不加说明',
    exact.why,
  )
}

eng.close()
try { rmSync(home, { recursive: true, force: true }) } catch {}
console.log(fails.length === 0 ? `ALL PASS — ${pass} passed` : `${fails.length} failed — ${pass} passed`)
process.exit(fails.length === 0 ? 0 : 1)
