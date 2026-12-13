// probe-consolidate-scope · 巩固摘要的可见范围要跟着材料走。
// P195：摘要以前按层默认（topic→workspace）落库，材料里只要有一条 private，私密正文就被带进工作区。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const results = []
const ok = (cond, name, detail = '') => {
  results.push(!!cond)
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond || detail === '' ? '' : `  <-- ${String(detail).slice(0, 320)}`}`)
}

const home = mkdtempSync(join(tmpdir(), 'p195-home-'))
const ws = mkdtempSync(join(tmpdir(), 'p195-ws-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false, consolidate: 'write' } })
await eng.trust(ws)
const A = { cwd: ws, agentId: 'A', sessionId: 'sa' }
const B = { cwd: ws, agentId: 'B', sessionId: 'sb' }
const text = (r) => String(r?.text ?? r ?? '')
const call = async (name, args, who) => {
  try { return text(await eng.call(name, args, who)) } catch (e) { return `⚠️ ${String(e?.message ?? e)}` }
}
const kw = ['青柠', '尾巴', '巩固']

const bodies = [
  'P195 私密一：青柠尾巴的雨伞落在七号站台的长椅上',
  'P195 私密二：青柠尾巴把蓝色钥匙借给了隔壁修车铺',
  'P195 私密三：青柠尾巴周二改了报表里的税率列',
  'P195 私密四：青柠尾巴决定把仓库搬到地下室',
]
let last = ''
for (const body of bodies) {
  last = await call('memory_remember', { content: body, level: 'lesson', project: 'p195', keywords: kw, importance: 3, scope: 'private' }, A)
}
ok(last.includes('已自动落一条巩固摘要'), 'P195a private 材料也真的落了摘要', last.slice(-400))

const bHits = await call('memory_search', { query: '青柠尾巴' }, B)
ok(!bHits.includes('青柠尾巴'), 'P195b 别人搜不到这些 private 正文', bHits.slice(0, 260))
const bSummary = await call('memory_search', { query: '巩固', status: 'all' }, B)
ok(!bSummary.includes('巩固（'), 'P195c 摘要本身也不在别人眼里', bSummary.slice(0, 260))

const aSummary = await call('memory_search', { query: '巩固', status: 'all' }, A)
ok(aSummary.includes('巩固（'), 'P195d 写它的 agent 自己看得到摘要（正对照）', aSummary.slice(0, 260))

const pubKw = ['柠檬皮', '公开', '巩固']
const pubBodies = [
  'P195 公开一：柠檬皮的采购单贴在茶水间门口',
  'P195 公开二：柠檬皮的供应商换了新的联系人',
  'P195 公开三：柠檬皮的折扣只在大宗订单里给',
  'P195 公开四：柠檬皮的验收标准写在第二页',
]
let pubLast = ''
for (const body of pubBodies) {
  pubLast = await call('memory_remember', { content: body, level: 'lesson', project: 'p195pub', keywords: pubKw, importance: 2, scope: 'workspace' }, B)
}
ok(pubLast.includes('已自动落一条巩固摘要'), 'P195e 公开材料照常落摘要（正对照）', pubLast.slice(-300))
const aPub = await call('memory_search', { query: '柠檬皮' }, A)
ok(aPub.includes('巩固（') && aPub.includes('柠檬皮'), 'P195f 公开摘要仍然跨 agent 可见（正对照）', aPub.slice(0, 300))

await eng.close()
try { rmSync(home, { recursive: true, force: true }); rmSync(ws, { recursive: true, force: true }) } catch {}
const passed = results.filter(Boolean).length
console.log(`\n结果：${passed}/${results.length} PASS`)
process.exit(passed === results.length ? 0 : 1)
