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

// [local-patch 2026-12-18 P540] resolveIdDetail 的短 id 缓存跨调用共享；小于 8 位的查询
// 不能靠 hiddenHit 的反向匹配认隐藏，因此也不能吃进别人留下的私有解析结果。
const { createLinkFlow } = await import(pathToFileURL(at('lib', 'macro', 'linkflow.js')).href)
const p540Full = '0abc123-1111-4111-8111-111111111111'
const p540Raw = p540Full.slice(0, 7)
const p540Calls = []
const p540Flow = createLinkFlow({
  bridge: {
    call: async () => ({ entry: {}, value: undefined, text: '' }),
    tryCall: async (name, args, exec) => {
      p540Calls.push(`${name}:${exec?.agentId ?? ''}:${args?.id ?? ''}`)
      if (name === 'memory_read' && (args?.id === p540Raw || args?.id === p540Full.slice(0, 8)) && exec?.agentId === 'A') {
        return { entry: { name }, value: { found: true, id: p540Full, status: 'active' }, text: '' }
      }
      if (name === 'memory_read') return { entry: { name }, value: { found: false }, text: '' }
      return { entry: undefined, value: undefined, text: '' }
    },
  },
})
const p540A = { agentId: 'A', visibility: { hidden: new Set() } }
const p540B = { agentId: 'B', visibility: { hidden: new Set([p540Full]) } }
const p540First = await p540Flow.resolveIdDetail(p540Raw, p540A)
ok(p540First.kind === 'ok' && p540First.id === p540Full, 'P540 前置：A 可把自己的条目解析成完整 id', JSON.stringify(p540First))
const p540BeforeB = p540Calls.length
const p540Second = await p540Flow.resolveIdDetail(p540Raw, p540B)
ok(p540Second.kind === 'missing' && p540Second.id !== p540Full && p540Calls.length === p540BeforeB + 1,
  'P540a 短前缀缓存不能让 B 绕过可见性拿到私有完整 id', `${JSON.stringify(p540Second)} calls=${p540Calls.slice(p540BeforeB).join('|')}`)
const p540EightPrefix = p540Full.slice(0, 8)
const p540First8 = await p540Flow.resolveIdDetail(p540EightPrefix, p540A)
ok(p540First8.kind === 'ok' && p540First8.id === p540Full, 'P540b 八位前缀对有权调用者仍能解析', JSON.stringify(p540First8))
const p540Before8 = p540Calls.length
const p540Warm = await p540Flow.resolveIdDetail(p540EightPrefix, p540A)
ok(p540Warm.kind === 'ok' && p540Calls.length === p540Before8, 'P540c 有权调用者重复解析仍可复用缓存（性能正对照）', JSON.stringify(p540Warm))
const p540Eight = await p540Flow.resolveIdDetail(p540EightPrefix, p540B)
ok(p540Eight.kind === 'hidden' && p540Eight.id !== p540Full && p540Calls.length === p540Before8,
  'P540d 八位前缀照旧在查缓存前识别为隐藏（正对照）', JSON.stringify(p540Eight))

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
