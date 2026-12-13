import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { root, at } from './_root.mjs'

const { createMacroEngine } = await import(pathToFileURL(at('lib/core/engine.js')).href)
const Meow = await import(pathToFileURL(at('vendor/meow-memory/lib/index.js')).href)

const home = mkdtempSync(join(tmpdir(), 'p172-home-'))
const ws = mkdtempSync(join(tmpdir(), 'p172-ws-'))
process.env.DSH_HOME = home
process.env.MACRO_MEMORY_HOME = home
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const ctx = { cwd: ws, agentId: 'A', sessionId: 'sa' }

const fails = []
const ok = (name, cond, note = '') => {
  if (!cond) fails.push(`${name}${note ? ` — ${note}` : ''}`)
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${note ? `  ${note}` : ''}`)
}
const rowOf = (id) => Meow.getDb(ws, '.dsh-meow').db.prepare('SELECT id, created_at, updated_at, last_accessed_at FROM fact WHERE id = ?').get(id)
const cols = Meow.getDb(ws, '.dsh-meow').db.prepare('PRAGMA table_info(fact)').all().map((one) => one.name)

const r = await eng.call('memory_remember', { content: '时间戳契约夹具：先写这一版。', level: 'fact', project: 'p172', keywords: ['时间戳'], importance: 2, scope: 'workspace' }, ctx)
const id = (String(r.text).match(/id=([0-9a-z-]+)/) || [])[1] || ''
const before = rowOf(id)
ok('T1 新建时 created_at 与 updated_at 都是写入时刻', Number.isInteger(before.created_at) && before.created_at === before.updated_at, `created ${before.created_at} / updated ${before.updated_at}`)
ok('T1b 没有单独的 dream_at 列（封存只推进 updated_at）', !cols.includes('dream_at') && cols.includes('updated_at'), `列：${cols.join(',')}`)

await new Promise((res) => setTimeout(res, 1100))
const up = await eng.call('memory_update', { id, content: '时间戳契约夹具：改过一版。' }, ctx)
const after = rowOf(id)
ok(
  'T2 改正文后 created_at 不动、updated_at 前进',
  up && after.created_at === before.created_at && after.updated_at > before.updated_at,
  `created ${before.created_at}→${after.created_at} · updated ${before.updated_at}→${after.updated_at}`,
)

const read = await eng.call('memory_read', { id }, ctx)
const afterRead = rowOf(id)
ok(
  'T3 读一次不改 updated_at（读不是写；last_accessed_at 可以动）',
  afterRead.updated_at === after.updated_at && String(read.text).includes('改过一版'),
  `updated ${after.updated_at}→${afterRead.updated_at} · accessed ${after.last_accessed_at}`,
)

const list = await eng.call('memory_search', { mode: 'list', sort: 'recent', project: 'p172', k: 5 }, ctx)
ok('T4 「最近更新」按 updated_at 排（改过的排前面）', String(list.text).includes('改过一版') && String(list.text).indexOf('改过一版') < 400, '排序说明在回执里')

const gloss = readFileSync(at('docs/GLOSSARY.md'), 'utf8')
ok(
  'T5 文档写清三种时间的区别（写入 / 封存 / 读取，不等于「又确认过」）',
  gloss.includes('updated_at') && gloss.includes('last_accessed_at') && gloss.includes('封存') && gloss.includes('不等于'),
  'GLOSSARY 有一节',
)

await eng.close()
console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.length}\n${fails.join('\n')}`)
process.exit(fails.length === 0 ? 0 : 1)
