import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'p552-home-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const Meow = await import(pathToFileURL(at('vendor', 'meow-memory', 'lib', 'index.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
const text = (r) => String(r?.text ?? r ?? '')
const workspace = (tag) => mkdtempSync(join(tmpdir(), `p552-${tag}-`))
const files = (ws) => readdirSync(ws, { recursive: true }).map(String).sort()
const exec = (ws, tag) => ({ cwd: ws, agentId: 'P552', sessionId: `p552-${tag}` })
let pass = 0
let fail = 0
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`PASS ${name}`) }
  else { fail++; console.log(`FAIL ${name}  <-- ${detail}`) }
}

const wsProject = workspace('project')
await eng.trust(wsProject)
const rProject = text(await eng.call('memory_project', { project: 'ghost552' }, exec(wsProject, 'project')))
ok('P552a 空工作区查普通项目仍给原生无名回执，但连库目录都不创建', /【项目：ghost552】/.test(rProject) && /一条都对不上/.test(rProject) && !existsSync(join(wsProject, '.dsh-meow')) && files(wsProject).length === 0, `${rProject.slice(0, 200)} :: ${files(wsProject)}`)

const wsDocs = workspace('docs')
await eng.trust(wsDocs)
const rDocs = text(await eng.call('memory_project', { project: 'ghost552', group: 'docs' }, exec(wsDocs, 'docs')))
ok('P552b 空工作区查文档视图仍报 0 篇 0 条，不借道宏层建库', rDocs.includes('【ghost552】文档视图（0 篇 / 0 条）') && rDocs.includes('还没有挂到文档的条目') && !existsSync(join(wsDocs, '.dsh-meow')) && files(wsDocs).length === 0, `${rDocs.slice(0, 260)} :: ${files(wsDocs)}`)

const rGlobal = text(await eng.call('memory_project', { project: 'global' }, exec(wsProject, 'global')))
ok('P552c 空库的全局项目也走原生空态，不留下库或会话文件', /【项目：global】/.test(rGlobal) && /project 字段正好写着这个名字的 active 条目是 0 条/.test(rGlobal) && files(wsProject).length === 0, `${rGlobal.slice(0, 260)} :: ${files(wsProject)}`)

const rFloor = text(await eng.call('memory_project', { project: 'ghost552', group: 'docs', budget: 50 }, exec(wsDocs, 'floor')))
ok('P552d 空文档视图仍保留低于最小预算的说明，不因省掉开库丢提示', rFloor.includes('budget 给的是 50') && rFloor.includes('最小可用上限 160') && files(wsDocs).length === 0, `${rFloor.slice(0, 300)} :: ${files(wsDocs)}`)

const wsDirect = workspace('direct')
await eng.trust(wsDirect)
const rawTool = await eng.def('memory_project').execute({ project: 'direct552' }, { agent: { id: 'P552', session: { id: 'p552-direct', header: { cwd: wsDirect } } } })
const rDirect = typeof rawTool === 'string' ? rawTool : text(rawTool)
ok('P552e 宿主直接执行注册工具也无副作用，返回原有无名文本', /一条都对不上/.test(rDirect) && files(wsDirect).length === 0, `${rDirect.slice(0, 220)} :: ${files(wsDirect)}`)

const wsReal = workspace('real')
await eng.trust(wsReal)
const realExec = exec(wsReal, 'real')
const body = 'P552 正对照：潮间带记录册的封皮是海盐色的。'
const wrote = text(await eng.call('memory_remember', {
  content: body, project: 'real552', importance: 3, keywords: ['real552'],
  docId: 'p552-doc', docTitle: '潮间带记录册', scope: 'workspace',
}, realExec))
const projectBody = 'P552 项目层正对照：退潮后岩池呈玻璃色，记录册按潮位分页。'
const wroteProject = text(await eng.call('memory_remember', {
  content: projectBody, level: 'project', subcategory: 'overview', project: 'real552', importance: 3, keywords: ['real552'], scope: 'workspace',
}, realExec))
const dbFile = join(wsReal, '.dsh-meow', 'memory.db')
const dbBefore = Meow.getDb(wsReal, '.dsh-meow')
const rowsBefore = JSON.stringify(['project', 'fact', 'rules'].map((level) => dbBefore.list(level, {}).map((r) => r.id).sort()))
const sessionFile = join(wsReal, '.dsh-meow', 'sessions', 'p552-real.json')

const full = text(await eng.call('memory_project', { project: 'real552' }, realExec))
ok('P552f 已有库的普通项目照常返回项目层记录，不被空库快路径截掉', /记忆已写入/.test(wrote) && /记忆已写入/.test(wroteProject) && full.includes('real552') && full.includes('退潮后岩池呈玻璃色'), `${wrote.slice(0, 140)} :: ${wroteProject.slice(0, 140)} :: ${full.slice(0, 520)}`)

const docsReal = text(await eng.call('memory_project', { project: 'real552', group: 'docs' }, realExec))
ok('P552g 已有库的文档视图照常显示标题与篇数', docsReal.includes('【real552】文档视图（1 篇 / 1 条）') && docsReal.includes('潮间带记录册'), docsReal.slice(0, 420))

const dbAfter = Meow.getDb(wsReal, '.dsh-meow')
const rowsAfter = JSON.stringify(['project', 'fact', 'rules'].map((level) => dbAfter.list(level, {}).map((r) => r.id).sort()))
ok('P552h 已有库两次全景读取不改七层或规则表的身份清单', existsSync(dbFile) && rowsBefore === rowsAfter, `${rowsBefore} :: ${rowsAfter}`)

let seen = null
try { seen = JSON.parse(readFileSync(sessionFile, 'utf8')) } catch {}
ok('P552i 已有库保留正常查询跟踪：写当前项目并记入 projectsQueried', seen?.currentProject === 'real552' && Array.isArray(seen?.projectsQueried) && seen.projectsQueried.includes('real552'), JSON.stringify(seen))

const idx = text(await eng.call('memory_project', { project: '*' }, exec(wsReal, 'index')))
ok('P552j 已有库的项目索引仍列出真实项目，不因本次修改隐藏或丢行', idx.includes('real552') && rowsAfter === rowsBefore, idx.slice(0, 320))

console.log(`\n${pass} PASS / ${fail} FAIL`)
process.exitCode = fail === 0 ? 0 : 1
try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
