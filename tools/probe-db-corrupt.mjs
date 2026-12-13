import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

let pass = 0
const fails = []
const ok = (name, cond, extra = '') => {
  if (cond) {
    pass += 1
    console.log(`PASS ${name}`)
  } else {
    fails.push(name)
    console.log(`FAIL ${name}${extra ? ` ${extra}` : ''}`)
  }
}

const box = mkdtempSync(join(tmpdir(), 'db-corrupt-'))
const home = join(box, 'home')
const badWs = join(box, 'bad')
const goodWs = join(box, 'good')
for (const d of [home, join(badWs, '.dsh-meow'), goodWs]) mkdirSync(d, { recursive: true })
process.env.DSH_HOME = home
writeFileSync(join(badWs, '.dsh-meow', 'memory.db'), 'this is not a sqlite file, just text'.repeat(40))

const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const engine = await createMacroEngine({
  dataDir: join(box, 'data'),
  homeDir: home,
  projectDir: '.dsh-meow',
  meow: { autoMigrate: false },
})
const bad = { cwd: badWs, agentId: 'corrupt', sessionId: 's-corrupt' }
const good = { cwd: goodWs, agentId: 'healthy', sessionId: 's-healthy' }
await engine.trust(badWs)
await engine.trust(goodWs)

let threw = false
let search = null
try {
  search = await engine.call('memory_search', { query: '发布窗口' }, bad)
} catch {
  threw = true
}
const sText = String(search?.text ?? '')
ok('C1 坏库的搜索不抛原始异常', threw === false)
ok('C1b 回执说「记忆库打不开」', sText.includes('记忆库打不开'), JSON.stringify(sText.slice(0, 120)))
ok('C1c 点出库文件路径', sText.includes('memory.db'))
ok('C1d 不再说成「还没有记忆」', !sText.includes('这个工作区还没有记忆'))
ok('C1e 标记为 refused', search?.refused === true)

const read = await engine.call('memory_read', { id: 'zzzzzzzz' }, bad)
ok('C2 坏库的读取同样说清', read?.refused === true && String(read?.text ?? '').includes('记忆库打不开'))

const write = await engine.call('memory_remember', { content: '坏库里的写入', project: 'p101', importance: 2, keywords: ['坏库', '写入', 'p101'] }, bad)
ok('C3 坏库的写入也拒绝并说清', write?.refused === true && String(write?.text ?? '').includes('记忆库打不开'))

const gw = await engine.call('memory_remember', { content: 'P101 好库对照：这条应当正常写进去。', project: 'p101', importance: 2, keywords: ['好库', '对照', '正常'] }, good)
ok('C4 正对照：好库照常写入', String(gw?.text ?? '').startsWith('✅'))
const gs = await engine.call('memory_search', { query: '好库对照' }, good)
ok('C4b 正对照：好库照常检索', String(gs?.text ?? '').includes('P101 好库对照'))

const stats = await engine.call('memory_admin', { action: 'stats' }, bad)
const st = String(stats?.text ?? '')
ok('C5 坏库的星图面板要先说库打不开', st.includes('记忆库打不开'), JSON.stringify(st.slice(0, 100)))
ok('C5b 并明说星图数字为空不代表库空', st.includes('星图数字全是空的') && st.includes('不代表库里没有记忆'))
const statsGood = String((await engine.call('memory_admin', { action: 'stats' }, good))?.text ?? '')
ok('C5c 正对照：好库的星图面板不加这句', !statsGood.includes('记忆库打不开'))

const amb = engine.ambient({ cwd: badWs })
ok('C6 坏库的注入取数不抛，退化为空', String(amb?.text ?? '') === '')
ok('C6b 并说清「记忆库打不开、这次不注入」', String(amb?.why ?? '').includes('记忆库打不开') && String(amb?.why ?? '').includes('这次不注入'))
const ambGood = engine.ambient({ cwd: goodWs })
ok('C6c 正对照：好库的注入照常出内容或明确空库理由', String(ambGood?.why ?? '').includes('记忆库打不开') === false)

engine.close()
console.log(`\n${fails.length === 0 ? 'ALL PASS' : `${fails.length} failed`} — ${pass} passed`)
process.exit(fails.length === 0 ? 0 : 1)
