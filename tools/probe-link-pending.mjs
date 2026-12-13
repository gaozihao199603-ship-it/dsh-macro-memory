import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

let pass = 0
const fails = []
const ok = (cond, name, extra = '') => {
  if (cond) { pass += 1; console.log('PASS ' + name) }
  else { fails.push(name); console.log('FAIL ' + name + (extra ? ' ' + extra : '')) }
}

const home = mkdtempSync(join(tmpdir(), 'probe-linkp-'))
const ws = mkdtempSync(join(tmpdir(), 'probe-linkp-ws-'))
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const links = await import(pathToFileURL(join(root, 'lib', 'macro', 'links.js')).href)
const eng = await createMacroEngine({ dataDir: join(home, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const exec = { cwd: ws, agentId: 'tester', sessionId: 's1' }
const kw = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8']
const idOf = (r) => (String(r?.text ?? '').match(/id=([0-9a-z-]+)/i) || [])[1] ?? ''
const say = async (name, args) => String((await eng.call(name, args, exec))?.text ?? '')
const a = idOf(await eng.call('memory_remember', { content: 'P119 甲：断线时必须把待补队列里那一笔撤掉', project: 'p119', keywords: kw, importance: 2 }, exec))
const b = idOf(await eng.call('memory_remember', { content: 'P119 乙：连线与断线要能成对地做完', project: 'p119', keywords: kw, importance: 2 }, exec))
const queued = () => links.readPending().filter((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a)).length

const linked = await say('memory_link', { action: 'link', a, b })
ok(linked.includes('连线已排队') && queued() === 1, 'L1 星图没建到节点时，连线先进待补队列', linked.split('\n')[0].slice(0, 90))
const un = await say('memory_link', { action: 'unlink', a, b })
ok(un.includes('这一笔已经撤掉了') && !un.includes('没有找到这条手工连线'), 'L2 断开时要说清撤掉的是队列里那一笔', un.slice(0, 120))
ok(queued() === 0, 'L3 撤掉之后队列里不许还留着这一对', String(queued()))
const again = await say('memory_link', { action: 'unlink', a, b })
ok(again.includes('没有找到这条手工连线') && !again.includes('已经撤掉了'), 'L4 队列本来就空时不许假称撤过一笔', again.split('\n')[0].slice(0, 100))
await say('memory_link', { action: 'link', a, b })
const un2 = await say('memory_link', { action: 'unlink', a, b })
ok(queued() === 0 && un2.includes('这一笔已经撤掉了'), 'L5 再来一轮仍然撤得干净', un2.split('\n')[0].slice(0, 100))

eng.close()
try { rmSync(home, { recursive: true, force: true }) } catch {}
try { rmSync(ws, { recursive: true, force: true }) } catch {}
console.log(fails.length === 0 ? 'ALL PASS' : 'FAILURES: ' + fails.length)
if (fails.length !== 0) process.exitCode = 1
