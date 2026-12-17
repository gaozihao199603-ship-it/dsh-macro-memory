import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'p547-home-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const Meow = await import(pathToFileURL(at('vendor', 'meow-memory', 'lib', 'index.js')).href)
const { treeOf, treeNote } = await import(pathToFileURL(at('lib', 'macro', 'tree.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
const text = (r) => String(r?.text ?? r ?? '')
let pass = 0
let fail = 0
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`PASS ${name}`) }
  else { fail++; console.log(`FAIL ${name}  <-- ${detail}`) }
}

const outside = mkdtempSync(join(tmpdir(), 'p547-outside-'))
await eng.trust(outside)
const A = { cwd: outside, agentId: 'A', sessionId: 'p547-outside' }
await eng.call('memory_remember', {
  content: 'P547 外部机密：钴蓝珊瑚第七码。', project: 'vault547', importance: 3, keywords: ['cobalt547'], scope: 'workspace',
}, A)
await eng.call('memory_remember', {
  content: 'P547 外部父节点：藏在第七片贝壳里的标题。', project: 'vault547', importance: 3, keywords: ['shell547'], scope: 'workspace',
}, A)
const live = Meow.getDb(outside, '.dsh-meow')
const secret = live.db.prepare("SELECT id, title, content FROM fact WHERE content LIKE '%钴蓝珊瑚第七码%'").get()
const parent = live.db.prepare("SELECT id FROM fact WHERE content LIKE '%外部父节点%'").get()
live.db.exec("CREATE TABLE IF NOT EXISTS memory_tree (parent_id TEXT NOT NULL DEFAULT '', child_id TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0)")
live.db.prepare('INSERT INTO memory_tree (parent_id, child_id, created_at) VALUES (?, ?, ?)').run(parent.id, secret.id, 1)
const outsideDir = join(outside, '.dsh-meow')
const linked = mkdtempSync(join(tmpdir(), 'p547-linked-'))
symlinkSync(outsideDir, join(linked, '.dsh-meow'), process.platform === 'win32' ? 'junction' : 'dir')
await eng.trust(linked)
const B = { cwd: linked, agentId: 'B', sessionId: 'p547-linked' }
const countRows = () => live.db.prepare('SELECT COUNT(*) AS n FROM fact').get().n
const targetBefore = live.db.prepare('SELECT content, hit_count, read_count, updated_at FROM fact WHERE id = ?').get(secret.id)
const rowsBefore = countRows()
const outsideFilesBefore = readdirSync(outsideDir).sort().join('|')

let direct = ''
try { Meow.getDb(linked, '.dsh-meow') } catch (err) { direct = `${err?.code ?? ''} ${err?.message ?? err}` }
ok('P547a 底层 getDb 拒绝工作区内的目录联接，不发句柄', /MEOW_STORAGE_LINKED/.test(direct) && /符号链接|目录联接/.test(direct), direct)

const read = await eng.call('memory_read', { id: secret.id, neighbors: 0 }, B)
const readText = text(read)
ok('P547b 真实 memory_read 拒绝联接库，不吐机密正文或标题', read.refused === true && /符号链接|目录联接/.test(readText) && !readText.includes('钴蓝珊瑚第七码') && !readText.includes('第七片贝壳'), readText.slice(0, 380))

const search = await eng.call('memory_search', { query: '钴蓝珊瑚第七码', k: 5 }, B)
const searchText = text(search)
ok('P547c 真实 memory_search 拒绝联接库，不返回外部命中', search.refused === true && /符号链接|目录联接/.test(searchText) && !searchText.includes('钴蓝珊瑚第七码') && !searchText.includes(String(secret.id)), searchText.slice(0, 380))

const write = await eng.call('memory_remember', {
  content: 'P547 从联接工作区写入的新内容。', project: 'vault547', importance: 2, keywords: ['p547write'], scope: 'workspace',
}, B)
ok('P547d 真实 memory_remember 拒绝联接库，不把新记忆写到外部', write.refused === true && /符号链接|目录联接/.test(text(write)) && !text(write).includes('记忆已写入'), text(write).slice(0, 380))

const amb = await eng.ambient({ cwd: linked, agentId: 'B' })
ok('P547e 注入取数拒绝联接库，不返回外部常驻内容', amb.refused === true && amb.text === '' && /符号链接|目录联接/.test(String(amb.why ?? '')), `${amb.text} :: ${amb.why}`)

const tree = treeOf({ workspace: linked, dir: '.dsh-meow', id: secret.id })
const treeText = treeNote({ workspace: linked, dir: '.dsh-meow', id: secret.id })
ok('P547f 蓝图树的两个直读口都拒绝联接库，不吐外部父子标题', /符号链接|目录联接/.test(String(tree.missing ?? '')) && tree.parents.length === 0 && tree.children.length === 0 && treeText === '', `${JSON.stringify(tree)} :: ${treeText}`)

const warnings = []
const oldEmit = process.emitWarning
process.emitWarning = (...args) => warnings.push(String(args[0]))
let backup = true
try { backup = Meow.backupMemoryDb(linked, '.dsh-meow') } finally { process.emitWarning = oldEmit }
ok('P547g backupMemoryDb 也拒绝联接库，不创建外部备份', backup === false && warnings.some((one) => /符号链接|目录联接/.test(one)) && !existsSync(`${join(outsideDir, 'memory.db')}.bak`), `backup=${backup} warnings=${warnings.join(' | ')}`)

const targetAfter = live.db.prepare('SELECT content, hit_count, read_count, updated_at FROM fact WHERE id = ?').get(secret.id)
const outsideFilesAfter = readdirSync(outsideDir).sort().join('|')
ok('P547h 五次拒绝前后外部行数、命中/阅读计数、更新时间和文件清单逐项不变', countRows() === rowsBefore && JSON.stringify(targetAfter) === JSON.stringify(targetBefore) && outsideFilesAfter === outsideFilesBefore, `rows ${rowsBefore}→${countRows()} files ${outsideFilesBefore}→${outsideFilesAfter}`)

const normal = mkdtempSync(join(tmpdir(), 'p547-normal-'))
await eng.trust(normal)
const C = { cwd: normal, agentId: 'C', sessionId: 'p547-normal' }
const wrote = await eng.call('memory_remember', {
  content: 'P547 正对照：普通工作区的贝壳仍然能记住。', project: 'normal547', importance: 2, keywords: ['normal547'], scope: 'workspace',
}, C)
const got = await eng.call('memory_search', { query: '普通工作区的贝壳仍然能记住', project: 'normal547', k: 5 }, C)
ok('P547i 正对照：普通工作区照常写入、检索并读到自己的内容', wrote.refused !== true && text(wrote).includes('记忆已写入') && text(got).includes('普通工作区的贝壳仍然能记住'), `${text(wrote).slice(0, 160)} :: ${text(got).slice(0, 200)}`)

const bases = mkdtempSync(join(tmpdir(), 'p547-alias-root-'))
const realWs = join(bases, 'real-ws')
const aliasWs = join(bases, 'alias-ws')
mkdirSync(realWs)
symlinkSync(realWs, aliasWs, process.platform === 'win32' ? 'junction' : 'dir')
await eng.trust(aliasWs)
const D = { cwd: aliasWs, agentId: 'D', sessionId: 'p547-alias' }
const viaAlias = await eng.call('memory_remember', {
  content: 'P547 正对照：工作区根本身是联接时仍可在它的正常库里工作。', project: 'alias547', importance: 2, keywords: ['alias547'], scope: 'workspace',
}, D)
const aliasGot = await eng.call('memory_search', { query: '工作区根本身是联接时仍可在它的正常库里工作', project: 'alias547', k: 5 }, D)
ok('P547j 正对照：工作区根本身经联接指向普通目录时，正常子目录仍可读写', viaAlias.refused !== true && text(aliasGot).includes('工作区根本身是联接'), `${text(viaAlias).slice(0, 180)} :: ${text(aliasGot).slice(0, 180)}`)

console.log(`\n${pass} PASS / ${fail} FAIL`)
process.exitCode = fail === 0 ? 0 : 1
try { rmSync(bases, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
