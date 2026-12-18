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

const fakeKey550 = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
await eng.call('memory_remember', {
  content: `P550 合成样例（仅探针）：${fakeKey550}`, project: 'auditvault550', importance: 3, keywords: ['p550secret'], scope: 'workspace',
}, A)
for (const [i, body550] of [
  'P550 模式甲：雨后检查门锁之前先把双手和钥匙擦干。',
  'P550 模式乙：海风太大时，把阳台的晾衣架先收回屋里。',
  'P550 模式丙：冬夜给窗台花盆换土时，要留出透气的缝隙。',
].entries()) {
  await eng.call('memory_remember', {
    content: body550, level: 'lesson', project: 'auditvault550', importance: 2,
    keywords: ['p550pattern'], pattern_key: 'p550-coral-ridge', scope: 'workspace',
  }, { ...A, sessionId: i === 2 ? 'p550-second' : 'p550-first' })
}
await eng.call('memory_remember', {
  content: 'P550 预算诱饵：外部额度榜首标题。', project: 'spend550', importance: 2, keywords: ['p550spend'], scope: 'workspace',
}, A)
const spend550 = live.db.prepare("SELECT id, hit_count FROM fact WHERE content LIKE 'P550 预算诱饵%'").get()
await eng.call('memory_search', { query: 'P550 预算诱饵：外部额度榜首标题。', project: 'spend550', k: 5 }, A)
const secret550 = live.db.prepare("SELECT id FROM fact WHERE content LIKE 'P550 合成样例%'").get()
const lessons550 = live.db.prepare("SELECT id FROM lesson WHERE keywords LIKE '%p550-coral-ridge%'").all()
const p550Exec = (cwd, id) => ({ agent: { id, session: { id: `p550-${id}`, header: { cwd } } } })
const direct550 = async (name, args, cwd = linked, id = 'B550') => String(await eng.def(name).execute(args, p550Exec(cwd, id)))
const audit550 = await direct550('memory_audit', { scope: 'secret', limit: 50 })
ok('P550a 宿主直接执行注册的 memory_audit，联接库的密钥扫描不吐外部条目 id、类别或项目', /符号链接|目录联接|这次没读/.test(audit550) && !audit550.includes(String(secret550.id)) && !audit550.includes('secret_in_memory') && !audit550.includes('auditvault550'), audit550.slice(0, 480))

const patterns550 = await direct550('memory_audit', { scope: 'patterns', limit: 50 })
ok('P550b 宿主直接执行注册的 memory_audit，联接库的模式扫描不吐外部 lesson id 或模式名', /符号链接|目录联接|这次没读/.test(patterns550) && !patterns550.includes(String(lessons550[0]?.id ?? '\u0000')) && !patterns550.includes('p550-coral-ridge'), patterns550.slice(0, 480))

const budget550 = await direct550('memory_admin', { action: 'budget', limit: 10 })
ok('P550c 宿主直接执行注册的 memory_admin，联接库的额度榜不吐外部标题、id 或估算字数', /符号链接|目录联接|这次没读/.test(budget550) && !budget550.includes('外部额度榜首标题') && !budget550.includes(String(spend550.id)) && !budget550.includes('额度都还没花过'), budget550.slice(0, 480))

const normalAudit550 = await direct550('memory_audit', { scope: 'secret', limit: 50 }, outside, 'A550')
const normalPatterns550 = await direct550('memory_audit', { scope: 'patterns', limit: 50 }, outside, 'A550')
const normalBudget550 = await direct550('memory_admin', { action: 'budget', limit: 10 }, outside, 'A550')
ok('P550d 正对照：普通工作区直接执行同一工具，密钥、模式候选和额度榜照常可审计', normalAudit550.includes('secret_in_memory') && normalAudit550.includes(String(secret550.id)) && normalPatterns550.includes('p550-coral-ridge') && lessons550.some((r) => normalPatterns550.includes(String(r.id))) && normalBudget550.includes('外部额度榜首标题') && normalBudget550.includes(String(spend550.id)), `${normalAudit550.slice(0, 180)} || ${normalPatterns550.slice(0, 180)} || ${normalBudget550.slice(0, 180)}`)

console.log(`\n${pass} PASS / ${fail} FAIL`)
process.exitCode = fail === 0 ? 0 : 1
try { rmSync(bases, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
