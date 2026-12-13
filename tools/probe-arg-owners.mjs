import { mkdirSync, mkdtempSync } from 'node:fs'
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

const box = mkdtempSync(join(tmpdir(), 'arg-owners-'))
const home = join(box, 'home')
const ws = join(box, 'ws')
mkdirSync(home, { recursive: true })
mkdirSync(ws, { recursive: true })
process.env.DSH_HOME = home

const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const engine = await createMacroEngine({
  dataDir: join(box, 'data'),
  homeDir: home,
  projectDir: '.dsh-meow',
  meow: { autoMigrate: false },
})
await engine.trust(ws)
const me = { cwd: ws, agentId: 'arg-owner', sessionId: 's-arg-owner' }
const call = async (tool, args) => await engine.call(tool, args, me)
const textOf = (r) => String(r?.text ?? r ?? '')
const idOf = (t) => String(String(t ?? '').match(/id=([0-9a-z-]+)/i)?.[1] ?? '')

const made = await call('memory_remember', {
  content: 'P100 参数归属夹具：退版时要把甲版换回来。',
  project: 'p100',
  importance: 2,
  keywords: ['参数', '归属', '退版', '夹具'],
})
const id = idOf(made.text)
await call('memory_update', { id, content: 'P100 参数归属夹具：现在是乙版。' })

const r1 = textOf(await call('memory_read', { id, restore: 1 }))
ok('A1 memory_read 的 restore 要说它属于 memory_update', r1.includes('「restore」是 memory_update 的参数'), JSON.stringify(r1.slice(-160)))
ok('A1b 并给出调用样子', r1.includes('memory_update({ id, restore: N })'))

const r2 = textOf(await call('memory_read', { id, context: 2 }))
ok('A2 memory_read 的 context 要说它属于 memory_search', r2.includes('「context」是 memory_search 的参数'))

const r3 = textOf(await call('memory_search', { query: '退版', neighbors: 3 }))
ok('A3 memory_search 的 neighbors 要说它属于 memory_read', r3.includes('「neighbors」是 memory_read 的参数'))

const r4 = textOf(await call('memory_update', { id, restore: 1 }))
ok('A4 正对照：memory_update 的 restore 不多话', !r4.includes('是 memory_update 的参数') && !r4.includes('是 memory_read 的参数'))

const r5 = textOf(await call('memory_read', { id, neighbors: 2 }))
ok('A5 正对照：memory_read 的 neighbors 不多话', !r5.includes('是 memory_read 的参数'))

const r6 = textOf(await call('memory_read', { id }))
ok('A6 不带就不多话', !r6.includes('的参数，memory_'))

engine.close()
console.log(`\n${fails.length === 0 ? 'ALL PASS' : `${fails.length} failed`} — ${pass} passed`)
process.exit(fails.length === 0 ? 0 : 1)
