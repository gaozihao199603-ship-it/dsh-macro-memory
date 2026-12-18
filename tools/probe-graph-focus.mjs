import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'
import { writeHomePointer } from './_home-pointer.mjs'

const mod = (p) => import(pathToFileURL(join(root, p)).href)
let pass = 0
let fail = 0
function check(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`PASS  ${name}  ${detail}`) } else { fail += 1; console.log(`FAIL  ${name}  ${detail}`) }
}

const tmp = mkdtempSync(join(tmpdir(), 'macro-graph-'))
const home = join(tmp, 'dsh-home')
const dataDir = join(tmp, 'data')
const ws = join(tmp, 'ws')
for (const d of [home, dataDir, ws]) mkdirSync(d, { recursive: true })
process.env.DSH_HOME = home
mkdirSync(join(home, 'storages'), { recursive: true })
writeHomePointer(home)
writeFileSync(join(home, 'storages', 'workspace.json'), JSON.stringify({ unit: { name: 'workspace', version: 2 }, tables: { workspaces: { 'probe-graph': { path: ws, title: 'probe-graph' } } } }), 'utf8')
const { createMacroEngine } = await mod('lib/core/engine.js')
const { graphDeepLink, GRAPH_NEIGHBORS_DEFAULT, GRAPH_NEIGHBORS_MAX } = await mod('lib/macro/defs/graph.js')
const { GUIDE_TEXT } = await mod('lib/macro/prompt.js')
const eng = await createMacroEngine({ dataDir, homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
try {
  eng.trust(ws)
  const exec = { cwd: ws, agentId: 'probe-graph', sessionId: 'probe-graph-1' }

  check('G1 工具面正好 10 个且含 memory_graph', eng.tools.length === 10 && eng.tools.some((t) => t.name === 'memory_graph'), eng.tools.map((t) => t.name).join(','))
  const graphDef = eng.tools.find((t) => t.name === 'memory_graph')
  check('G2 memory_graph 声明只读且只有 id/neighbors 两个参数',
    /只读/.test(graphDef?.description ?? '') && JSON.stringify(Object.keys(graphDef?.parameters?.properties ?? {}).sort()) === JSON.stringify(['id', 'neighbors']),
    graphDef?.description ?? '')
  check('G3 深链编码正确且指向现有星图面板的 focus 参数',
    graphDeepLink(' abc/123 ') === '/api/memory-nebula/app?focus=abc%2F123' && readFileSync(join(root, 'vendor/dsh-memory-nebula/lib/web/app.js'), 'utf8').includes("params.get('focus')"),
    graphDeepLink(' abc/123 '))
  check('G4 手册写明 memory_graph 且总长仍在余量内', GUIDE_TEXT.includes('memory_graph') && GUIDE_TEXT.length <= 1280, `len=${GUIDE_TEXT.length}`)

  const wA = await eng.call('memory_remember', { content: '星图聚焦探针 A：蓝鲸在数字海洋里换气，尾巴带起一串气泡。', project: '探针', keywords: ['星图聚焦', '蓝鲸', '气泡'], importance: 2, level: 'fact' }, exec)
  const idA = /id=([0-9a-z][0-9a-z-]{5,})/.exec(wA.text)?.[1] ?? ''
  const wB = await eng.call('memory_remember', { content: '星图聚焦探针 B：和 A 相邻的珊瑚礁记忆。', project: '探针', keywords: ['星图聚焦', '珊瑚礁'], importance: 2, level: 'fact' }, exec)
  const idB = /id=([0-9a-z][0-9a-z-]{5,})/.exec(wB.text)?.[1] ?? ''
  const linked = await eng.call('memory_link', { a: idA, b: idB, action: 'link', note: '探针相邻' }, exec)
  check('G5 种子两条记忆并建一条真实连线', idA.length > 0 && idB.length > 0 && /已连|连上|建立|连线成功|固化连线/.test(linked.text ?? ''), `${idA.slice(0, 8)}→${idB.slice(0, 8)} ${String(linked.text).slice(0, 70)}`)

  const g = await eng.call('memory_graph', { id: idA, neighbors: 3 }, exec)
  const text = String(g.text ?? '')
  check('G6 聚焦卡片保留原文、标明焦点并给可点击深链',
    text.includes('🕸️ 星图聚焦') && text.includes('蓝鲸在数字海洋里换气') && text.includes(`[打开星图并定位这条记忆](${graphDeepLink(idA)})`) && text.includes(idA),
    text.slice(0, 120))
  check('G7 指定邻居时列出真实相连的 B（来自星图 inspect）', text.includes('连接到的记忆') && text.includes(idB.slice(0, 8)), text.includes(idB.slice(0, 8)) ? 'has-B' : text.slice(-240))

  const g0 = await eng.call('memory_graph', { id: idA, neighbors: 0 }, exec)
  const t0 = String(g0.text ?? '')
  check('G8 neighbors=0 只给卡片与深链，不列邻居', t0.includes('蓝鲸在数字海洋里换气') && t0.includes(`[打开星图并定位这条记忆](${graphDeepLink(idA)})`) && !t0.includes('连接到的记忆') && t0.includes('neighbors=0'), t0.slice(-100))

  const gd = await eng.call('memory_graph', { id: idA }, exec)
  check('G9 默认 neighbors=6 且默认结果也列出 B', String(gd.text ?? '').includes(idB.slice(0, 8)) && GRAPH_NEIGHBORS_DEFAULT === 6 && GRAPH_NEIGHBORS_MAX === 40, `default=${GRAPH_NEIGHBORS_DEFAULT}`)

  const gnone = await eng.call('memory_graph', { id: 'not-a-real-memory-id' }, exec)
  const tn = String(gnone.text ?? '')
  check('G10 不存在的 id 如实报查不到、不附深链', /没找到|查不到|未找到|不存在|没有找到/.test(tn) && !tn.includes('/api/memory-nebula/app?focus='), tn.slice(0, 140))

  let missingMsg = ''
  try {
    const gmissing = await eng.call('memory_graph', {}, exec)
    missingMsg = String(gmissing.text ?? '')
  } catch (err) {
    missingMsg = String(err?.message ?? err)
  }
  check('G11 缺 id 在装配层被挡住（不生成空卡片深链）', /缺少必填参数.*id/.test(missingMsg) && !missingMsg.includes('/api/memory-nebula/app?focus='), missingMsg.slice(0, 100))

  const { createGraph } = await mod('lib/macro/defs/graph.js')
  const stubFlow = {
    call: async () => ({ text: '星图缺省探针正文', value: { id: '0mxrncvu0-abcdefabcdefabcdefabcdefab', content: '星图缺省探针正文' } }),
    flushLinks: async () => {},
    tryCall: async () => ({ entry: undefined, def: undefined, value: undefined, text: '星图邻居这次没完成：nebula_inspect 没装配。' }),
  }
  const noStar = await createGraph({ flow: stubFlow, config: {}, meowDir: () => '.dsh-meow' }).execute({ id: '0mxrncvu0-abcdefabcdefabcdefabcdefab', neighbors: 3 }, { cwd: ws, visibility: { hidden: null } })
  const tNo = String(noStar ?? '')
  check('G12 星图未就绪时如实说缺、仍保留卡片与深链且不伪造邻居段', tNo.includes('星图缺省探针正文') && tNo.includes('/api/memory-nebula/app?focus=') && /星图.*(没|未).*(完成|答上来|查成|查到)|没有邻居段/.test(tNo) && !tNo.includes('连接到的记忆'), tNo.slice(-140))

  const clientSrc = readFileSync(join(root, 'lib/core/client.js'), 'utf8')
  check('G13 memory_graph 在客户端只读集合中（服务断线时不会排进待补写队列）', /READONLY_TOOLS\s*=\s*new Set\(\[[^\]]*'memory_graph'/.test(clientSrc), 'READONLY_TOOLS')

  let p549Flushes = 0
  const p549Flow = {
    call: async () => ({ text: 'P549 只读正文', value: { id: '0mp549aa-abcdefabcdefabcdefabcdefab', content: 'P549 只读正文', status: 'active' } }),
    flushLinks: async () => { p549Flushes += 1 },
    tryCall: async () => ({ entry: undefined, def: undefined, value: undefined, text: '星图邻居这次没完成：探针未接星图。' }),
  }
  const p549Card = await createGraph({ flow: p549Flow, config: {}, meowDir: () => '.dsh-meow' }).execute(
    { id: '0mp549aa-abcdefabcdefabcdefabcdefab', neighbors: 0 }, { cwd: ws, visibility: { hidden: null } })
  check('P549a 只读聚焦不触发待补连线或摘账', p549Flushes === 0 && String(p549Card).includes('P549 只读正文'), `flushes=${p549Flushes}`)

  const w549 = await eng.call('memory_remember', { content: 'P549 只读计数正对照：海面月光不改变库里的使用次数。', project: '探针', keywords: ['只读计数', '海面月光'], importance: 2, level: 'fact' }, exec)
  const id549 = /id=([0-9a-z][0-9a-z-]{5,})/.exec(w549.text)?.[1] ?? ''
  const db549 = new DatabaseSync(join(ws, '.dsh-meow', 'memory.db'), { readOnly: true })
  const readCount549 = () => db549.prepare('SELECT hit_count, read_count, last_accessed_at FROM fact WHERE id = ?').get(id549)
  const before549 = readCount549()
  const card549 = await eng.call('memory_graph', { id: id549, neighbors: 0 }, exec)
  const after549 = readCount549()
  check('P549b 聚焦卡片不改访问次数或最后访问时间，正文正常返回',
    id549.length > 0 && String(card549.text ?? '').includes('海面月光') && JSON.stringify(before549) === JSON.stringify(after549),
    `${JSON.stringify(before549)} -> ${JSON.stringify(after549)}`)
  const plainRead549 = await eng.call('memory_read', { id: id549, neighbors: 0 }, exec)
  const afterPlain549 = readCount549()
  db549.close()
  check('P549c 普通 memory_read 仍按原口径记一次阅读与最近访问',
    String(plainRead549.text ?? '').includes('海面月光') && afterPlain549.read_count === after549.read_count + 1 && Number(afterPlain549.last_accessed_at) > Number(after549.last_accessed_at),
    `${JSON.stringify(after549)} -> ${JSON.stringify(afterPlain549)}`)

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail) process.exitCode = 1
} finally {
  await eng.close?.()
  try { rmSync(tmp, { recursive: true, force: true }) } catch {}
}
