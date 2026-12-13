import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

// [local-patch 2026-12-13 P144] 连线是往共享星图上写：别人 private 的目标既不许连，也不许排队。
const home = mkdtempSync(join(tmpdir(), 'p144-home-'))
process.env.DSH_HOME = home
const ws = mkdtempSync(join(tmpdir(), 'p144-ws-'))
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const linksMod = await import(pathToFileURL(at('lib', 'macro', 'links.js')).href)

const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const A = { cwd: ws, agentId: 'A', sessionId: 'p144-a' }
const B = { cwd: ws, agentId: 'B', sessionId: 'p144-b' }
const text = (r) => String(r?.text ?? r ?? '')
const idOf = (r) => (/id=([0-9a-z-]+)/i.exec(text(r)) ?? [])[1] ?? ''

const results = []
const ok = (cond, name, extra = '') => results.push({ ok: Boolean(cond), name, extra })

const priv = idOf(await eng.call('memory_remember', {
  content: 'P144 甲：A 的私有条目，B 连不上',
  project: 'p144', importance: 3, keywords: ['p144'], scope: 'private',
}, A))
const openId = idOf(await eng.call('memory_remember', {
  content: 'P144 乙：共享条目，谁都能连',
  project: 'p144', importance: 2, keywords: ['p144'], scope: 'workspace',
}, A))
ok(priv !== '' && openId !== '', 'P144 前置：一条 private、一条 shared 写得进库', `${priv} ${openId}`)

const queuedNow = () => linksMod.readPending().length
const before = queuedNow()

const hiddenLink = text(await eng.call('memory_remember', {
  content: 'P144 丙：B 的新条目，想连 A 的私有条目',
  project: 'p144', importance: 2, keywords: ['p144'], links: [priv],
}, B))
ok(hiddenLink.includes('不在你的可见范围里'), 'P144a 连别人 private 的目标要当面说看不见', hiddenLink.slice(0, 200))
ok(!hiddenLink.includes('已排队 1 条'), 'P144b 不许说「关联已排队 1 条」', hiddenLink.slice(0, 200))
ok(queuedNow() === before, 'P144c 待补队列里一条都不许进', `before=${before} after=${queuedNow()}`)

const hiddenUpdate = text(await eng.call('memory_update', {
  id: idOf(await eng.call('memory_remember', {
    content: 'P144 丁：B 自己的一条', project: 'p144', importance: 2, keywords: ['p144'],
  }, B)),
  links: [priv],
}, B))
ok(hiddenUpdate.includes('不在你的可见范围里'), 'P144d 改记忆时顺手连同样挡住', hiddenUpdate.slice(0, 200))
ok(queuedNow() === before, 'P144e 那次也没往队列里放东西', `after=${queuedNow()}`)

const goodLink = text(await eng.call('memory_remember', {
  content: 'P144 戊：B 连一条共享条目',
  project: 'p144', importance: 2, keywords: ['p144'], links: [openId],
}, B))
ok(goodLink.includes('已排队 1 条'), 'P144f 共享目标照旧排队（正对照）', goodLink.slice(0, 200))
ok(queuedNow() === before + 1, 'P144g 正对照真进了队列一条', `after=${queuedNow()}`)

const randomLink = text(await eng.call('memory_remember', {
  content: 'P144 己：B 连一条不存在的 id',
  project: 'p144', importance: 2, keywords: ['p144'], links: ['0zzzzzzz-0000-0000-0000-000000000000'],
}, B))
ok(!randomLink.includes('已排队 1 条'), 'P144h 不存在的 id 也不排进队列', randomLink.slice(0, 200))
ok(queuedNow() === before + 1, 'P144i 队列没有因此多一条', `after=${queuedNow()}`)

let bad = 0
for (const one of results) {
  if (one.ok) console.log(`PASS ${one.name}`)
  else {
    bad += 1
    console.log(`FAIL ${one.name}  ${one.extra}`)
  }
}
console.log(bad === 0 ? `ALL PASS — ${results.length} passed` : `FAILURES: ${bad}`)
process.exit(bad === 0 ? 0 : 1)
