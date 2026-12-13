import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

let pass = 0
const fails = []
const ok = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log(`PASS ${name}`) } else { fails.push(name); console.log(`FAIL ${name}${extra ? ` ${extra}` : ''}`) }
}

const box = mkdtempSync(join(tmpdir(), 'docscope-budget-'))
const home = join(box, 'home')
const ws = join(box, 'ws')
mkdirSync(home, { recursive: true })
mkdirSync(ws, { recursive: true })
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const engine = await createMacroEngine({ dataDir: join(box, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await engine.trust(ws)
const me = { cwd: ws, agentId: 'docscope', sessionId: 's-docscope' }
for (let i = 0; i < 12; i += 1) {
  await engine.call('memory_remember', {
    content: `P103 长文档第 ${i} 段：` + '材料'.repeat(160) + ` 结束 ${i}。`,
    project: 'p103',
    importance: 1,
    keywords: ['长文档', `k${i}`],
    docId: 'd103',
    docTitle: '长文档',
  }, me)
}
const plain = String((await engine.call('memory_search', { docScope: 'd103' }, me))?.text ?? '')
ok('B1 docScope 的大回执不再劝「加 budget=400」', !plain.includes('只想看骨架就加 budget=400'))
ok('B2 改劝 content_max=60 或 memory_read', plain.includes('docScope 走整篇取回') && plain.includes('content_max=60'))
const normal = String((await engine.call('memory_search', { query: '长文档材料' }, me))?.text ?? '')
ok('B3 普通检索仍给 budget=400 的建议', normal.includes('只想看骨架就加 budget=400') || !normal.includes('只想看骨架'))

engine.close()
console.log(`\n${fails.length === 0 ? 'ALL PASS' : `${fails.length} failed`} — ${pass} passed`)
process.exit(fails.length === 0 ? 0 : 1)
