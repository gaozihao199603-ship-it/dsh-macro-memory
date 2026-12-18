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

// [local-patch 2026-12-18 P548] 欠账的“还在不在 / 谁接手”必须按当前工作区现查：
// 共享缓存曾把别的工作区的短前缀解析结果复用回来，也把已消失、已换代的旧结果当成一直有效。
const { runFixDebt } = await import(pathToFileURL(at('lib', 'macro', 'defs', 'link.js')).href)
for (const one of linksMod.readPending()) linksMod.dropPending(one.a, one.b)
const p548Old = '0mp548aa-11111111111111111111111111111111'
const p548Heir = '0mp548bb-22222222222222222222222222222222'
const p548Anchor = '0mp548cc-33333333333333333333333333333333'
const p548State = new Map([
  [p548Old, { found: true, id: p548Old, status: 'stale', content: `旧结论。\n（已被取代：${p548Heir}「新结论」，2026-12-18）` }],
  [p548Heir, { found: true, id: p548Heir, status: 'active', content: '新结论。' }],
])
const p548Calls = []
const p548Flow = createLinkFlow({
  bridge: {
    call: async () => ({ entry: undefined, value: undefined, text: '' }),
    tryCall: async (name, args, exec) => {
      p548Calls.push(`${exec?.agent?.session?.header?.cwd ?? ''}:${args?.id ?? ''}`)
      if (name !== 'memory_read') return { entry: undefined, value: undefined, text: '' }
      const got = p548State.get(`${exec?.agent?.session?.header?.cwd ?? ''}|${args?.id ?? ''}`) ?? p548State.get(args.id)
      if (got === 'down') return { entry: undefined, value: undefined, text: '记忆工具这次没接上' }
      if (got?.found === true) return { entry: { name }, value: got, text: '' }
      return { entry: { name }, value: { found: false, id: args.id }, text: '' }
    },
  },
})
linksMod.queuePending(p548Anchor, p548Old, '原注', linksMod.PENDING_REASONS.failed)
const p548Fix = await runFixDebt(p548Flow, {})
ok(
  linksMod.readPending().some((one) => one.a === p548Anchor && one.b === p548Heir) &&
    !linksMod.readPending().some((one) => one.a === p548Anchor && one.b === p548Old) && /改指 1 条/.test(p548Fix),
  'P548a 真实 fixDebt 把 stale 旧目标的待补欠账改指给唯一接手者',
  `${p548Fix} pending=${JSON.stringify(linksMod.readPending().filter((one) => one.a === p548Anchor))}`,
)
for (const one of linksMod.readPending()) linksMod.dropPending(one.a, one.b)
const p548Alive = '0mp548dd-44444444444444444444444444444444'
p548State.set(p548Alive, { found: true, id: p548Alive, status: 'active', content: '正常在库，无取代句。' })
linksMod.queuePending(p548Anchor, p548Alive, '原注', linksMod.PENDING_REASONS.failed)
const p548Wait = await runFixDebt(p548Flow, {})
ok(
  linksMod.readPending().some((one) => one.a === p548Anchor && one.b === p548Alive) && /再等 1 条/.test(p548Wait),
  'P548b 正常 active 目标照旧再等，不因现查被误改指或摘除',
  p548Wait,
)
for (const one of linksMod.readPending()) linksMod.dropPending(one.a, one.b)
const p548Flaky = '0mp548ee-55555555555555555555555555555555'
let p548FlakyCalls = 0
const p548FlakyFlow = createLinkFlow({
  bridge: {
    call: async () => ({ entry: undefined, value: undefined, text: '' }),
    tryCall: async (name, args) => {
      if (name !== 'memory_read') return { entry: undefined, value: undefined, text: '' }
      p548FlakyCalls += 1
      if (args.id === p548Flaky && p548FlakyCalls === 1) return { entry: { name }, value: { found: true, id: p548Flaky, status: 'stale', content: '' }, text: '' }
      return { entry: undefined, value: undefined, text: '记忆工具这次超时了' }
    },
  },
})
linksMod.queuePending(p548Anchor, p548Flaky, '原注', linksMod.PENDING_REASONS.failed)
const p548FlakyText = await runFixDebt(p548FlakyFlow, {})
ok(
  linksMod.readPending().some((one) => one.a === p548Anchor && one.b === p548Flaky) && /没查成 1 条/.test(p548FlakyText) && !/摘除 1 条/.test(p548FlakyText),
  'P548c 查到 stale 目标后读取代内容时瞬时掉线，欠账仍留着且报没查成',
  `${p548FlakyText} calls=${p548FlakyCalls}`,
)
for (const one of linksMod.readPending()) linksMod.dropPending(one.a, one.b)
const p548Ws1 = 'p548-workspace-one'
const p548Ws2 = 'p548-workspace-two'
const p548Raw = '0abc548w'
const p548Full1 = `${p548Raw}-1111-4111-8111-111111111111`
const p548Full2 = `${p548Raw}-9999-4999-8999-999999999999`
const p548WsCalls = []
const p548WsFlow = createLinkFlow({
  bridge: {
    call: async () => ({ entry: undefined, value: undefined, text: '' }),
    tryCall: async (name, args, exec) => {
      p548WsCalls.push(`${exec.agent.session.header.cwd}:${args.id}`)
      const here = exec.agent.session.header.cwd
      if (name === 'memory_read' && args.id === p548Raw) {
        return { entry: { name }, value: { found: true, id: here === p548Ws1 ? p548Full1 : p548Full2, status: 'active' }, text: '' }
      }
      return { entry: undefined, value: undefined, text: '' }
    },
  },
})
const p548Exec1 = { agent: { session: { header: { cwd: p548Ws1 } } }, visibility: { hidden: new Set() } }
const p548Exec2 = { agent: { session: { header: { cwd: p548Ws2 } } }, visibility: { hidden: new Set() } }
const p548Got1 = await p548WsFlow.resolveIdDetail(p548Raw, p548Exec1)
const p548Got2 = await p548WsFlow.resolveIdDetail(p548Raw, p548Exec2)
ok(
  p548Got1.id === p548Full1 && p548Got2.id === p548Full2 && p548WsCalls.length === 2,
  'P548d 两个工作区同前缀各查各的完整 id，解析缓存不跨库复用',
  `one=${JSON.stringify(p548Got1)} two=${JSON.stringify(p548Got2)} calls=${p548WsCalls.join('|')}`,
)
const p548CacheId = '0mp548ff-66666666666666666666666666666666'
const p548CacheRaw = p548CacheId.slice(0, 8)
p548State.set(p548CacheRaw, { found: true, id: p548CacheId, status: 'active', content: '现在在库。' })
const p548Known1 = await p548Flow.resolveKnownId(p548CacheRaw, {})
p548State.set(p548CacheRaw, { found: false, id: p548CacheRaw })
const p548Known2 = await p548Flow.resolveKnownId(p548CacheRaw, {})
ok(p548Known1 === 'yes' && p548Known2 === 'no',
  'P548e 目标后来消失时，欠账查证口给当前答案 no，不吃旧 yes 缓存',
  `before=${p548Known1} after=${p548Known2}`)
const p548CrossOld = '0mp54899-77777777777777777777777777777777'
const p548CrossHeir = '0mp54898-88888888888888888888888888888888'
p548State.set(`${p548Ws1}|${p548CrossOld}`, { found: true, id: p548CrossOld, status: 'stale', content: `（已被取代：${p548CrossHeir}「接手」，2026-12-18）` })
p548State.set(p548Ws1, undefined)
p548State.set(`p548-state-ws2|${p548CrossOld}`, { found: true, id: p548CrossOld, status: 'active', content: '第二个工作区里它仍是当前结论，未被取代。' })
p548State.set(p548CrossOld, { found: true, id: p548CrossOld, status: 'stale', content: `（已被取代：${p548CrossHeir}「接手」，2026-12-18）` })
const p548CrossFlowBridge = {
  call: async () => ({ entry: undefined, value: undefined, text: '' }),
  tryCall: async (name, args, exec) => {
    if (name !== 'memory_read') return { entry: undefined, value: undefined, text: '' }
    const here = exec.agent.session.header.cwd
    const got = here === p548Ws2 && args.id === p548CrossOld
      ? { found: true, id: p548CrossOld, status: 'active', content: '第二个工作区里它仍是当前结论，未被取代。' }
      : p548State.get(args.id)
    return got?.found === true ? { entry: { name }, value: got, text: '' } : { entry: { name }, value: { found: false, id: args.id }, text: '' }
  },
}
const p548CrossFlow = createLinkFlow({ bridge: p548CrossFlowBridge })
const p548Heirs1 = await p548CrossFlow.supersededBy(p548CrossOld, p548Exec1)
const p548Heirs2 = await p548CrossFlow.supersededBy(p548CrossOld, p548Exec2)
ok(p548Heirs1.length === 1 && p548Heirs1[0] === p548CrossHeir && p548Heirs2.length === 0,
  'P548f 接手者查询也按当前工作区现查，不把库一的结果串到库二',
  `one=${JSON.stringify(p548Heirs1)} two=${JSON.stringify(p548Heirs2)}`)
const p548PrivOld = '0mp54897-99999999999999999999999999999999'
const p548PrivHeir = '0mp54896-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
p548State.set(p548PrivOld, { found: true, id: p548PrivOld, status: 'stale', content: `（已被取代：${p548PrivHeir}「不能告诉你的接手条」，2026-12-18）` })
p548State.set(p548PrivHeir, 'down')
linksMod.queuePending(p548Anchor, p548PrivOld, '原注', linksMod.PENDING_REASONS.failed)
const p548PrivText = await runFixDebt(p548Flow, { visibility: { hidden: new Set([p548PrivHeir]) } })
ok(
  linksMod.readPending().some((one) => one.a === p548Anchor && one.b === p548PrivOld) &&
    !linksMod.readPending().some((one) => one.a === p548Anchor && one.b === p548PrivHeir) && /再等 1 条/.test(p548PrivText),
  'P548g 标记指向被隐藏的接手者时不外连、也不拿隐藏组与掉线组做存在性区分',
  p548PrivText,
)
for (const one of linksMod.readPending()) linksMod.dropPending(one.a, one.b)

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
