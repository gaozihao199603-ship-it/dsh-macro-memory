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
const ws2 = mkdtempSync(join(tmpdir(), 'probe-linkp-ws2-'))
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

await eng.trust(ws2)
const exec2 = { cwd: ws2, agentId: 'tester2', sessionId: 's2' }
const c = idOf(await eng.call('memory_remember', { content: 'P401 丙：另一个工作区的待补欠账不能被本区顺手摘掉', project: 'p401', keywords: kw, importance: 2 }, exec2))
const d = idOf(await eng.call('memory_remember', { content: 'P401 丁：另一个工作区的连线也要留在原地等本区主人补', project: 'p401', keywords: kw, importance: 2 }, exec2))
const pendOf = (x, y) => links.readPending().find((e) => e.a === x && e.b === y)
const pendAB = () => links.readPending().find((e) => (e.a === a || a.startsWith(e.a)) && (e.b === b || b.startsWith(e.b)))
links.queuePending(a.slice(0, 12), b.slice(0, 12), 'P401 手工预置', links.PENDING_REASONS.notBuilt, ws)
const eng2 = await createMacroEngine({ dataDir: join(home, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng2.call('memory_read', { id: c, neighbors: 0 }, exec2)
ok(Boolean(pendAB()), 'P401b B 工作区读记忆不许摘掉 A 工作区的欠账', `ab=${JSON.stringify(pendAB() ?? null)}`)
const panel2 = String((await eng.call('memory_admin', { action: 'links' }, exec2))?.text ?? '')
ok(Boolean(pendAB()) && !panel2.includes(a.slice(0, 12)) && !panel2.includes(b.slice(0, 12)) && panel2.includes('其他工作区'), 'P401c B 工作区面板不碰也不列 A 的欠账', panel2.replace(/\n/g, ' | ').slice(0, 420))
let calls2 = 0
let tried2 = 0
const r2 = await links.flushPending({
  tryCall: async () => { calls2 += 1; return { entry: {}, text: links.LINKED_MARK } },
  isLinked: links.isLinkedText,
  resolve: async (id) => { tried2 += 1; return { kind: 'ok', id } },
  exec: exec2,
  workspace: ws2,
  budgetMs: 4000,
  limit: 10,
})
ok(r2.tried === 0 && calls2 === 0 && tried2 === 0 && Boolean(pendAB()), 'P401d B 工作区补连轮一条都不碰 A 的欠账', JSON.stringify(r2))
let calls1 = 0
const r1 = await links.flushPending({
  tryCall: async () => { calls1 += 1; return { entry: {}, text: links.LINKED_MARK } },
  isLinked: links.isLinkedText,
  resolve: async (id) => ({ kind: 'ok', id }),
  exec,
  workspace: ws,
  budgetMs: 4000,
  limit: 10,
})
ok(r1.tried === 1 && r1.linked === 1 && calls1 === 1 && !pendAB(), 'P401e A 工作区自己能补掉自己的欠账', JSON.stringify(r1))
await say('memory_link', { action: 'link', a, b })
ok(pendOf(a, b)?.ws === ws, 'P401a A 工作区排队的欠账记住自己的工作区', JSON.stringify(pendOf(a, b) ?? null))
links.dropPending(a, b, ws)
await eng.call('memory_link', { action: 'link', a: c, b: d }, exec2)
ok(pendOf(c, d)?.ws === ws2, 'P401f B 工作区排队也带自己的归属', JSON.stringify(pendOf(c, d) ?? null))
let calls3 = 0
const r3 = await links.flushPending({
  tryCall: async () => { calls3 += 1; return { entry: {}, text: links.LINKED_MARK } },
  isLinked: links.isLinkedText,
  resolve: async (id) => { calls3 += 1; return { kind: 'ok', id } },
  exec,
  workspace: ws,
  budgetMs: 4000,
  limit: 10,
})
ok(r3.tried === 0 && calls3 === 0 && !pendAB() && Boolean(pendOf(c, d)), 'P401g A 工作区补连轮也不碰 B 的欠账', JSON.stringify(r3))

const fix1 = String((await eng.call('memory_link', { action: 'fixDebt' }, exec))?.text ?? '')
ok(/待补连线：0 条/.test(fix1) && Boolean(pendOf(c, d)), 'P401h A 工作区 fixDebt 也不碰 B 的欠账', fix1.split('\n')[0].slice(0, 180))
const audit1 = String((await eng.call('memory_audit', { scope: 'links' }, exec))?.text ?? '')
ok(!audit1.includes(c.slice(0, 8)) && !audit1.includes(d.slice(0, 8)) && audit1.includes('不属于这个工作区'), 'P401i A 工作区体检不点名 B 的欠账', audit1.replace(/\n/g, ' | ').slice(-260))

eng2.close()
eng.close()
try { rmSync(home, { recursive: true, force: true }) } catch {}
try { rmSync(ws, { recursive: true, force: true }) } catch {}
try { rmSync(ws2, { recursive: true, force: true }) } catch {}
console.log(fails.length === 0 ? 'ALL PASS' : 'FAILURES: ' + fails.length)
if (fails.length !== 0) process.exitCode = 1
