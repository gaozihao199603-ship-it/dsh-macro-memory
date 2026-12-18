/**
 * 探针：第九工具 memory_audit（只读诊断器）。
 *
 * 守五条底线：
 *  ① 只读：不调用 memory_admin / memory_link / memory_dream，不写预算、队列、错边账、快照；
 *  ② 结构化：正文里有可解析的 findings JSON，每条都带下一步工具与参数；
 *  ③ 不误报：预算没贴顶、队列空、错边账空、体检 0 项时，不硬造问题；
 *  ④ 分域：scope 能只查一段，limit 能收口；
 *  ⑤ 星图缺席时明确说「这次没算」，不把失败写成「干净」。
 *
 * 全部在临时目录里做，不碰真实库。用法：node tools/probe-audit.mjs
 */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'
import { writeHomePointer } from './_home-pointer.mjs'

const mod = (p) => import(pathToFileURL(join(root, p)).href)

let pass = 0
let fail = 0
function check(name, cond, detail = '') {
  if (cond) {
    pass += 1
    console.log(`PASS  ${name}  ${detail}`)
  } else {
    fail += 1
    console.log(`FAIL  ${name}  ${detail}`)
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'macro-audit-'))
const ws = join(tmp, 'ws')
const home = join(tmp, 'home')
for (const d of [ws, home, join(ws, '.dsh-meow')]) mkdirSync(d, { recursive: true })
process.env.DSH_HOME = join(tmp, 'dsh-home')
mkdirSync(join(process.env.DSH_HOME, 'storages'), { recursive: true })
writeHomePointer(home)

const { createUnifiedTools } = await mod('lib/macro/tools.js')
const Store = await mod('lib/macro/store.js')
const Snapshot = await mod('lib/macro/snapshot.js')
const Meow = await mod('vendor/meow-memory/lib/index.js')
const exec = { agent: { session: { header: { cwd: ws } } } }
const config = { injectMaxChars: 4800, injectMode: 'compiler', toolWaitMs: 20 }

/** 星图侧的极简桥：只挂 nebula_hygiene，并记录所有调用。 */
function starBridge(hygieneText = '记忆体检：共 0 项（只诊断，不动任何记忆）') {
  const calls = []
  const entries = new Map()
  const add = (name, fn) =>
    entries.set(name, {
      name,
      vendor: 'stub',
      def: { name, execute: fn },
      options: {},
    })
  add('nebula_hygiene', async (args) => {
    calls.push({ name: 'nebula_hygiene', args })
    return hygieneText
  })
  const bridge = {
    has: (n) => entries.has(n),
    get: (n) => entries.get(n),
    names: () => [...entries.keys()],
    awaitTool: async (n) => entries.get(n),
    async call(name, args) {
      const e = entries.get(name)
      if (!e) throw new Error('macro-memory：这项能力还没就绪')
      const value = await e.def.execute(args)
      return { entry: e, def: e.def, value, text: typeof value === 'string' ? value : value.text }
    },
    async tryCall(name, args) {
      try {
        return await bridge.call(name, args)
      } catch (err) {
        return { entry: undefined, def: undefined, value: undefined, text: `未完成：${String(err?.message ?? err)}` }
      }
    },
    promptDeclarations: () => [],
  }
  return { bridge, calls }
}

const toolsOf = (bridge) =>
  createUnifiedTools({ bridge, config }).reduce((acc, def) => {
    acc.set(def.name, def)
    return acc
  }, new Map())

function jsonOf(text) {
  const m = /```json\n([\s\S]*?)\n```/.exec(String(text))
  if (!m) return null
  try {
    return JSON.parse(m[1])
  } catch {
    return null
  }
}

function codesOf(text) {
  const parsed = jsonOf(text)
  return Array.isArray(parsed?.findings) ? parsed.findings.map((f) => f.code) : []
}

function cleanState({ hygiene = '记忆体检：共 0 项（只诊断，不动任何记忆）' } = {}) {
  const { bridge, calls } = starBridge(hygiene)
  const tools = toolsOf(bridge)
  return { tools, calls, audit: tools.get('memory_audit') }
}

// ── 一、工具面与 schema ───────────────────────────────────────────────────────
{
  const { audit } = cleanState()
  check('A1 第九工具已注册为 memory_audit', Boolean(audit), audit?.name ?? 'missing')
  check('A2 描述单行且不超过 200 字', typeof audit?.description === 'string' && !audit.description.includes('\n') && audit.description.length <= 200, `${audit?.description?.length ?? 0} 字`)
  check('A3 描述写明只读与结构化建议', /只读|零写入/.test(audit?.description ?? '') && /suggestedTool|建议/.test(audit?.description ?? ''), audit?.description ?? '')
  check('A4 scope 八档枚举', JSON.stringify(audit?.parameters?.properties?.scope?.enum) === JSON.stringify(['all', 'budget', 'links', 'graph', 'snapshot', 'secret', 'project', 'patterns']), JSON.stringify(audit?.parameters?.properties?.scope?.enum))
  check('A5 scope 不是必填', !(audit?.parameters?.required ?? []).includes('scope'), JSON.stringify(audit?.parameters?.required ?? []))
  check('A6 有 limit 整型参数', audit?.parameters?.properties?.limit?.type === 'integer', audit?.parameters?.properties?.limit?.type ?? '')
}

// ── 二、干净状态：不许硬造问题，也不许偷偷写 ───────────────────────────────────
{
  const { audit, calls } = cleanState()
  const out = String(await audit.execute({ scope: 'all' }, exec))
  const findings = jsonOf(out)?.findings
  check('B1 干净状态 findings 是空数组', Array.isArray(findings) && findings.length === 0, JSON.stringify(codesOf(out)))
  check('B2 干净状态仍然说明「没发现问题」', /没发现|没有需要处理/.test(out), out.split('\n')[0])
  check('B3 只读星图调用一次', calls.length === 1 && calls[0].name === 'nebula_hygiene', JSON.stringify(calls))
  check('B4 没有调用任何写工具', !calls.some((c) => /memory_(remember|update|link|dream|admin)/.test(c.name)), JSON.stringify(calls.map((c) => c.name)))
}

// ── 三、预算：坏 JSON 与连续贴顶 ───────────────────────────────────────────────
{
  const budgetPath = join(ws, '.dsh-meow', 'inject-budget.json')
  writeFileSync(budgetPath, '{坏掉的 JSON', 'utf8')
  const { audit } = cleanState()
  const out = String(await audit.execute({ scope: 'budget' }, exec))
  const f = jsonOf(out)?.findings ?? []
  const hit = f.find((x) => x.code === 'inject_budget_invalid')
  check('C1 坏预算 JSON 被点名', Boolean(hit), JSON.stringify(f.map((x) => x.code)))
  check('C2 坏预算建议 reset，且是 memory_admin', hit?.suggestedTool === 'memory_admin' && hit?.suggestedArgs?.action === 'inject_budget' && hit?.suggestedArgs?.inject?.reset === true, JSON.stringify(hit?.suggestedArgs))
  check('C3 坏预算需要确认', hit?.requiresConfirmation === true, String(hit?.requiresConfirmation))
  check('C4 坏预算不写文件', readFileSync(budgetPath, 'utf8') === '{坏掉的 JSON', readFileSync(budgetPath, 'utf8'))
}
{
  const budgetPath = join(ws, '.dsh-meow', 'inject-budget.json')
  writeFileSync(budgetPath, JSON.stringify({ replay: 2000, snapshot: 1200, project: 900, written: 400 }), 'utf8')
  const log = join(ws, '.dsh-meow', 'dream-debug.log')
  appendFileSync(log, [
    '[2026-12-10T12:00:00.000Z] inject-snapshot kind=replay chars=1990 cap=2000 source=runtime mode=compiler ids=9',
    '[2026-12-10T12:01:00.000Z] inject-snapshot kind=replay chars=1955 cap=2000 source=runtime mode=compiler ids=8',
  ].join('\n') + '\n', 'utf8')
  const { audit } = cleanState()
  const out = String(await audit.execute({ scope: 'budget' }, exec))
  const hit = (jsonOf(out)?.findings ?? []).find((x) => x.code === 'inject_budget_saturated')
  check('D1 连续两次重放 ≥95% 被点名', Boolean(hit), JSON.stringify(codesOf(out)))
  check('D2 建议抬 replay 且只给建议', hit?.suggestedTool === 'memory_admin' && Number(hit?.suggestedArgs?.inject?.replay) > 2000, JSON.stringify(hit?.suggestedArgs))
  check('D3 贴顶建议必须确认', hit?.requiresConfirmation === true, String(hit?.requiresConfirmation))
}

// ── 四、待补连线：报数量、给 fixDebt，不改队列 ────────────────────────────────
{
  // [local-patch 2026-12-13 P146] 队列是全局的（P137）：只有真在本工作区库里的 id 才算「你的欠账」。
  // 夹具以前直接写四个假 id，P137 之后它们被正确归成「别的库欠账」——先真写进去再排。
  const dbx = Meow.getDb(ws, '.dsh-meow')
  for (const id of ['aaaaaaaa-1111', 'bbbbbbbb-2222', 'cccccccc-3333', 'dddddddd-4444']) {
    dbx.insert({ id, level: 'fact', content: `P137 队列夹具 ${id}`, importance: 2 })
  }
  const p = Store.pendingPath()
  mkdirSync(join(p, '..'), { recursive: true })
  const entries = [
    { a: 'aaaaaaaa-1111', b: 'bbbbbbbb-2222', note: '重复', ts: Date.now() - 1000, reason: '节点待入图' },
    { a: 'cccccccc-3333', b: 'dddddddd-4444', note: '', ts: Date.now() - 2000, reason: '星图太慢待重试' },
  ]
  const raw = entries.map((e) => JSON.stringify(e)).join('\n') + '\n'
  writeFileSync(p, raw, 'utf8')
  const before = readFileSync(p, 'utf8')
  const { audit } = cleanState()
  const out = String(await audit.execute({ scope: 'links' }, exec))
  const hit = (jsonOf(out)?.findings ?? []).find((x) => x.code === 'pending_links')
  check('E1 队列两条被点名', hit?.evidence?.includes('2') || hit?.detail?.includes('2'), JSON.stringify(hit))
  check('E2 建议 memory_link fixDebt', hit?.suggestedTool === 'memory_link' && hit?.suggestedArgs?.action === 'fixDebt', JSON.stringify(hit?.suggestedArgs))
  check('E3 队列文件一个字节没动', readFileSync(p, 'utf8') === before, `${before.length} 字节`)
  check('E4 建议执行后要复审计', String(hit?.verifyBy ?? '').includes('memory_audit'), hit?.verifyBy ?? '')

  // 别的库欠下的那一笔：只报数，不列 id，也不算成这个工作区的债。
  appendFileSync(p, `${JSON.stringify({ a: 'eeeeeeee-5555', b: 'ffffffff-6666', note: '', ts: Date.now(), reason: '别的库' })}\n`, 'utf8')
  const outForeign = String(await cleanState().audit.execute({ scope: 'links' }, exec))
  const hitForeign = (jsonOf(outForeign)?.findings ?? []).find((x) => x.code === 'pending_links')
  check('E5 别的库欠账只报数、不列 id', hitForeign?.detail?.includes('不属于这个工作区') && !String(hitForeign?.evidence ?? '').includes('eeeeeeee'), String(hitForeign?.detail ?? '').slice(0, 120))

  // 队列空时审计不该顺手开库：那会让「干净工作区」多出一份空 memory.db。
  const rawSaved = readFileSync(p, 'utf8')
  writeFileSync(p, '', 'utf8')
  const wsClean = join(tmp, 'ws-links-clean')
  mkdirSync(join(wsClean, '.dsh-meow'), { recursive: true })
  const execClean = { agent: { session: { header: { cwd: wsClean } } } }
  await cleanState().audit.execute({ scope: 'links' }, execClean)
  check('E6 队列空时审计不建库', !existsSync(join(wsClean, '.dsh-meow', 'memory.db')), join(wsClean, '.dsh-meow', 'memory.db'))
  writeFileSync(p, rawSaved, 'utf8')
}

// P551：待补队列非空也不能把只读审计变成建库/迁移入口。
{
  const p = Store.pendingPath()
  const rawSaved = readFileSync(p, 'utf8')
  const ghostId = '551a0001-1111-4111-8111-000000000001'
  const ghostPeer = '551a0002-2222-4222-8222-000000000002'
  const ghostExec = (cwd) => ({ agent: { session: { header: { cwd } } } })

  const absent = join(tmp, 'ws-links-absent')
  mkdirSync(absent, { recursive: true })
  writeFileSync(p, `${JSON.stringify({ a: ghostId, b: ghostPeer, note: '', ts: Date.now(), reason: 'P551 清空的库', ws: absent })}\n`, 'utf8')
  const outAbsent = String(await cleanState().audit.execute({ scope: 'links' }, ghostExec(absent)))
  const fAbsent = jsonOf(outAbsent)?.findings ?? []
  check('P551a 队列非空、库目录不存在：只读审计不建 .dsh-meow', !existsSync(join(absent, '.dsh-meow')), JSON.stringify({ codes: fAbsent.map((f) => f.code), db: existsSync(join(absent, '.dsh-meow')) }))
  check('P551b 看不见的待补 id 不出现在审计回执', !outAbsent.includes(ghostId) && !outAbsent.includes(ghostPeer), fAbsent.map((f) => f.code).join(' / '))

  const empty = join(tmp, 'ws-links-empty-store')
  mkdirSync(join(empty, '.dsh-meow'), { recursive: true })
  const keep = join(empty, '.dsh-meow', 'owner-note.txt')
  writeFileSync(keep, '不得改写或增删的哨兵', 'utf8')
  const beforeFiles = readdirSync(join(empty, '.dsh-meow')).sort().join('|')
  writeFileSync(p, `${JSON.stringify({ a: ghostId, b: ghostPeer, note: '', ts: Date.now(), reason: 'P551 空库目录', ws: empty })}\n`, 'utf8')
  const outEmpty = String(await cleanState().audit.execute({ scope: 'links' }, ghostExec(empty)))
  const fEmpty = jsonOf(outEmpty)?.findings ?? []
  const afterFiles = readdirSync(join(empty, '.dsh-meow')).sort().join('|')
  check('P551c 队列非空、已有空库目录：审计不新建 memory.db 或其他文件', afterFiles === beforeFiles && !existsSync(join(empty, '.dsh-meow', 'memory.db')), afterFiles)
  check('P551d 空库目录下待补 id 不当成本区欠账列出', !outEmpty.includes(ghostId) && !outEmpty.includes(ghostPeer), fEmpty.map((f) => f.code).join(' / '))
  writeFileSync(p, rawSaved, 'utf8')
}

// P283：待补队列超过 6 条时，evidence 要说明还有多少条没列。
{
  const dbx = Meow.getDb(ws, '.dsh-meow')
  const ids = []
  for (let i = 1; i <= 16; i += 1) {
    const id = `p283-a-${String(i).padStart(4, '0')}`
    ids.push(id)
    dbx.insert({ id, level: 'fact', content: `P283 待补夹具 ${i}`, importance: 2 })
  }
  const p = Store.pendingPath()
  const saved = readFileSync(p, 'utf8')
  const rows = Array.from({ length: 8 }, (_, i) => ({
    a: ids[i * 2],
    b: ids[i * 2 + 1],
    note: '',
    ts: Date.now() - i,
    reason: '待补测试',
  }))
  writeFileSync(p, rows.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')
  const hit = (jsonOf(String(await cleanState().audit.execute({ scope: 'links' }, exec)))?.findings ?? []).find((x) => x.code === 'pending_links')
  check(
    'P283a 队列 8 条：evidence 只列前 6 条时说明还有 2 条没列',
    hit?.evidence?.includes('…还有 2 条没列（共 8 条）') &&
      hit.evidence.includes(ids[0]) &&
      hit.evidence.includes(ids[10]) &&
      !hit.evidence.includes(ids[12]),
    JSON.stringify(String(hit?.evidence ?? '').slice(-90)),
  )
  writeFileSync(p, rows.slice(0, 6).map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')
  const hit6 = (jsonOf(String(await cleanState().audit.execute({ scope: 'links' }, exec)))?.findings ?? []).find((x) => x.code === 'pending_links')
  check(
    'P283b 正对照：队列 6 条时不出现「没列」，第 6 对仍列出',
    hit6?.evidence?.includes(ids[10]) && hit6.evidence.includes(ids[11]) && !hit6.evidence.includes('没列'),
    JSON.stringify(String(hit6?.evidence ?? '').slice(-90)),
  )
  writeFileSync(p, saved, 'utf8')
}

// ── 五、错边账：压着的跳给出 mute，不替你断 ───────────────────────────────────
{
  const file = Store.neighborSuspectPath(ws)
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, JSON.stringify({ v: 1, round: 5, edges: { 'aaaaaaaa|bbbbbbbb': { n: 3, first: 2, last: 5 } } }), 'utf8')
  const before = readFileSync(file, 'utf8')
  const { audit, calls } = cleanState()
  const out = String(await audit.execute({ scope: 'links' }, exec))
  const hit = (jsonOf(out)?.findings ?? []).find((x) => x.code === 'suspect_edges')
  check('F1 连标三轮的错边被点名', Boolean(hit), JSON.stringify(codesOf(out)))
  check('F2 建议 mute 并带成对 id', hit?.suggestedTool === 'memory_link' && hit?.suggestedArgs?.action === 'mute' && Array.isArray(hit?.suggestedArgs?.pairs) && hit.suggestedArgs.pairs.length === 1, JSON.stringify(hit?.suggestedArgs))
  check('F3 错边账文件一个字节没动', readFileSync(file, 'utf8') === before, `${before.length} 字节`)
  check('F4 审计没有顺手调星图连线', !calls.some((c) => c.name === 'nebula_link'), JSON.stringify(calls.map((c) => c.name)))
}

// ── 六、星图体检：非零才报，空图不报「干净」 ──────────────────────────────────
{
  const { audit } = cleanState({ hygiene: '记忆体检：共 3 项（只诊断，不动任何记忆）\n\n疑似重复（2）\n- [fact] A ↔ B\n\n孤立（1）\n- [fact] C' })
  const out = String(await audit.execute({ scope: 'graph' }, exec))
  const hit = (jsonOf(out)?.findings ?? []).find((x) => x.code === 'graph_hygiene')
  check('G1 体检 3 项被点名', Boolean(hit) && /3/.test(JSON.stringify(hit)), JSON.stringify(hit))
  check('G2 建议 memory_admin hygiene', hit?.suggestedTool === 'memory_admin' && hit?.suggestedArgs?.action === 'hygiene', JSON.stringify(hit?.suggestedArgs))
  check('G3 报的是只诊断、不改记忆', /只诊断|不改/.test(JSON.stringify(hit)), JSON.stringify(hit))
}
{
  const EMPTY = '记忆体检：星图里还没有节点（图是空的），这次体检等于没算——「0 项」不是「很干净」。等星图建起来（约 12s 一轮巡检）再查一次；记忆本身没受影响。'
  const { audit } = cleanState({ hygiene: EMPTY })
  const out = String(await audit.execute({ scope: 'graph' }, exec))
  const hit = (jsonOf(out)?.findings ?? []).find((x) => x.code === 'graph_unavailable')
  check('H1 空图被归成「没算」而不是「干净」', Boolean(hit) && /没算/.test(JSON.stringify(hit)), JSON.stringify(jsonOf(out)?.findings ?? []))
  check('H2 空图建议稍后重试而不是动手修', hit?.requiresConfirmation === false && hit?.suggestedArgs?.action === 'hygiene', JSON.stringify(hit?.suggestedArgs))
}

// ── 七、快照：没有快照是风险，不是错误 ────────────────────────────────────────
{
  writeFileSync(join(ws, '.dsh-meow', 'memory.db'), 'fake-db', 'utf8')
  const { audit } = cleanState()
  const out = String(await audit.execute({ scope: 'snapshot' }, exec))
  const hit = (jsonOf(out)?.findings ?? []).find((x) => x.code === 'snapshot_missing')
  check('I1 无快照时点名风险', Boolean(hit), JSON.stringify(codesOf(out)))
  check('I2 建议 memory_admin snapshot', hit?.suggestedTool === 'memory_admin' && hit?.suggestedArgs?.action === 'snapshot' && hit?.suggestedArgs?.apply === false, JSON.stringify(hit?.suggestedArgs))
  check('I3 轻等级、不需要确认', hit?.severity === 'low' && hit?.requiresConfirmation === false, `${hit?.severity}/${hit?.requiresConfirmation}`)

  const dir = Snapshot.snapshotDir(ws)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'memory-20261210-120000.db'), 'fake', 'utf8')
  const out2 = String(await audit.execute({ scope: 'snapshot' }, exec))
  const still = (jsonOf(out2)?.findings ?? []).some((x) => x.code === 'snapshot_missing')
  check('I4 有快照后不再报缺失', !still, JSON.stringify(codesOf(out2)))

  // [local-patch 2026-12-13 P129] 「有一份快照」不等于「有一份能用的快照」：上面那份 'fake' 就是
  // 打不开的残片，I4 只要求「不再报缺失」——以前这里同样一个字不提，全坏时审计说没事。
  const unreadable = (jsonOf(out2)?.findings ?? []).find((x) => x.code === 'snapshot_unreadable')
  check('P129a 只有坏快照时点名「没有一份读得动」', Boolean(unreadable), JSON.stringify(codesOf(out2)))
  check('P129b 坏快照的等级与建议都对', unreadable?.severity === 'medium' && unreadable?.suggestedArgs?.action === 'snapshot' && /文件头不是 SQLite/.test(String(unreadable?.evidence ?? '')), `${unreadable?.severity} / ${String(unreadable?.evidence ?? '').slice(0, 60)}`)

  // 一份真 SQLite + 一份更新的坏文件：最新那份读不出来，但还有能用的，要说清「能用的是谁」。
  const { DatabaseSync } = await import('node:sqlite')
  const goodSnap = join(dir, 'memory-20261211-120000.db')
  const g = new DatabaseSync(goodSnap)
  g.exec('CREATE TABLE fact (id TEXT)')
  g.close()
  const brokenNew = join(dir, 'memory-20261212-120000.db')
  writeFileSync(brokenNew, 'not-a-db', 'utf8')
  const t0 = Date.now() - 3 * 86400000
  utimesSync(goodSnap, new Date(t0), new Date(t0))
  utimesSync(brokenNew, new Date(t0 + 86400000), new Date(t0 + 86400000))
  const out3 = String(await audit.execute({ scope: 'snapshot' }, exec))
  const newestBad = (jsonOf(out3)?.findings ?? []).find((x) => x.code === 'snapshot_newest_unreadable')
  check('P129c 最新那份坏了但还有能用的：点名可用的是哪一份', Boolean(newestBad) && /memory-20261211-120000\.db/.test(String(newestBad?.detail ?? '')), JSON.stringify(codesOf(out3)))
  check('P129d 这时不再说「一份都读不动」', !codesOf(out3).includes('snapshot_unreadable'), JSON.stringify(codesOf(out3)))

  // 落后：库刚写过，最新可用快照停在 10 天前 → 退回去会丢这 10 天。
  const dbFile = join(ws, '.dsh-meow', 'memory.db')
  utimesSync(dbFile, new Date(), new Date())
  // 多给一小时：从设置时间到审计读时间会漂几毫秒，正好 10 天会被算成「9 天多」（慢机器上偶发假红）。
  utimesSync(goodSnap, new Date(Date.now() - 10 * 86400000 - 3600000), new Date(Date.now() - 10 * 86400000 - 3600000))
  const out4 = String(await audit.execute({ scope: 'snapshot' }, exec))
  const stale = (jsonOf(out4)?.findings ?? []).find((x) => x.code === 'snapshot_stale')
  check('P129e 快照比库落后一周以上：说清会丢几天', Boolean(stale) && /落后 10 天/.test(String(stale?.detail ?? '')), JSON.stringify(codesOf(out4)))
  utimesSync(goodSnap, new Date(), new Date())
  utimesSync(brokenNew, new Date(Date.now() - 86400000), new Date(Date.now() - 86400000))
  const out5 = String(await audit.execute({ scope: 'snapshot' }, exec))
  check('P129f 快照跟得上时这三条都不报', !codesOf(out5).some((c) => c === 'snapshot_stale' || c === 'snapshot_unreadable'), JSON.stringify(codesOf(out5)))
}

// ── 八、scope 与 limit ───────────────────────────────────────────────────────
{
  const { audit, calls } = cleanState({ hygiene: '记忆体检：共 2 项' })
  const out = String(await audit.execute({ scope: 'snapshot' }, exec))
  check('J1 scope=snapshot 不查星图', calls.length === 0, JSON.stringify(calls))
  check('J2 scope=snapshot 不报预算类', !codesOf(out).includes('inject_budget_invalid'), JSON.stringify(codesOf(out)))
  const limited = String(await audit.execute({ scope: 'all', limit: 1 }, exec))
  const f = jsonOf(limited)?.findings
  check('J3 limit=1 最多一条', Array.isArray(f) && f.length <= 1, `${f?.length ?? 'null'} 条`)
}
{
  const { audit } = cleanState({ hygiene: '记忆体检：共 2 项' })
  const noWs = await audit.execute({ scope: 'budget' }, {})
  check('K1 没工作区时不抛错，明确说读不了', /工作区|读不了/.test(String(noWs)), String(noWs).split('\n')[0])
}

// ── 九、密钥域（0.59.4）：已入库的要报，但不许复述正文 ───────────────────────
// 直接建一张最小库来播种：这里考的是「只读扫描看见什么」，不是写入路径；
// 不经过 memory_remember，就不会牵进连线/星图那半条链。
{
  const ws2 = join(tmp, 'ws-secret')
  mkdirSync(join(ws2, '.dsh-meow'), { recursive: true })
  const exec2 = { agent: { session: { header: { cwd: ws2 } } } }
  const KEY = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(ws2, '.dsh-meow', 'memory.db'))
  db.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT)')
  db.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('factsecret0001', 'active', `导出脚本里粘进来的 key：${KEY}`)
  db.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('factclean00002', 'active', '这条是干净的：没有任何密钥，只是一句普通笔记。')
  db.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('factstale0003', 'stale', `旧的 key：${KEY}`)

  const { audit } = cleanState()
  const out = String(await audit.execute({ scope: 'secret' }, exec2))
  const f = jsonOf(out)?.findings ?? []
  const hits = f.filter((x) => x.code === 'secret_in_memory')
  const hit = hits[0]
  check('L1 库里已有的密钥被点名（active 与 stale 都算）', hits.length === 2, JSON.stringify(f.map((x) => x.code)))
  check('L2 审计不回显密钥原文', !out.includes(KEY) && !out.includes('ABCDEFGHIJ'), out.split('\n')[0])
  check('L3 建议 memory_read 且带完整 id', hit?.suggestedTool === 'memory_read' && typeof hit?.suggestedArgs?.id === 'string' && hit.suggestedArgs.id.length > 8, JSON.stringify(hit?.suggestedArgs))
  check('L4 等级 high，且明说只提示不改正文', hit?.severity === 'high' && /只提示|不动正文/.test(String(hit?.verifyBy)), `${hit?.severity} / ${hit?.verifyBy ?? ''}`)
  check('L5 干净的那条不报', !JSON.stringify(f).includes('factclean00002'), JSON.stringify(f.map((x) => x.evidence)))

  db.exec('DROP TABLE fact')
  db.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT)')
  db.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('factclean00004', 'active', '干净')
  db.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('factarchived5', 'archived', `已归档：${KEY}`)
  db.close()
  const out2 = String(await audit.execute({ scope: 'secret' }, exec2))
  check('L6 归档条目不报（审计只查还在用的）', (jsonOf(out2)?.findings ?? []).length === 0, JSON.stringify(codesOf(out2)))
  const all3 = String(await audit.execute({ scope: 'all' }, exec2))
  check('L7 scope=all 也带密钥域（不再有旧的脏库）', !(jsonOf(all3)?.findings ?? []).some((x) => x.code === 'secret_in_memory'), JSON.stringify(codesOf(all3)))
}

// ── 九·五、审计的密钥域也要过隐藏账（2026-12-13 P34）─────────────────────────
// 审计是「读」：别人的 private 条目不该被扫出「这条第几行像密钥」、更不该把 id 与
// memory_read 建议一起递过来。这一节钉住「有隐藏账就跳过、自己的照常报」。
{
  const wsS = join(tmp, 'ws-secret-hidden')
  mkdirSync(join(wsS, '.dsh-meow'), { recursive: true })
  const KEY = 'sk-abcdefghijklmnopqrstuvwxyz012345'
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(wsS, '.dsh-meow', 'memory.db'))
  db.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT)')
  db.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('seen0001aaaa', 'active', `我自己的 key：${KEY}`)
  db.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('hid00002bbbb', 'active', `别人的 key：${KEY}`)
  db.close()
  const { audit } = cleanState()
  const openExec = { agent: { session: { header: { cwd: wsS } } } }
  const blind = { agent: { session: { header: { cwd: wsS } } }, visibility: { hidden: new Set(['hid0000']) } }
  const outOpen = String(await audit.execute({ scope: 'secret' }, openExec))
  const outBlind = String(await audit.execute({ scope: 'secret' }, blind))
  const openHits = (jsonOf(outOpen)?.findings ?? []).filter((x) => x.code === 'secret_in_memory')
  check('P34a 没有隐藏账时两条都点名（对照）', openHits.length === 2, String(openHits.length))
  check('P34b 标了 private 的那条不扫、不点名', !outBlind.includes('hid00002bbbb') && !outBlind.includes('hid0000'), outBlind.split('\n')[0])
  check('P34c 自己的那条照常点名', outBlind.includes('seen0001aaaa'), outBlind.split('\n')[0])
}

// ── 十、草稿里的密钥（0.59.5）：第二个落点也要盖住 ───────────────────────────
// 蓝图草稿不在记忆库里（`$DSH_HOME/memory-nebula/nebula.db`），但发布那一刻会写进去；
// 0.59.4 只扫了 memory.db，这一节钉住「侧车也扫、只扫本工作区、已删不扫、不回显」。
// wsD 提到块外：第十一节要拿同一个工作区再扫两轮，验证句柄真的关了。
const wsD = join(tmp, 'ws-draft')
{
  
  mkdirSync(join(wsD, '.dsh-meow'), { recursive: true })
  const execD = { agent: { session: { header: { cwd: wsD } } } }
  const KEY2 = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  const nebDir = join(process.env.DSH_HOME, 'memory-nebula')
  mkdirSync(nebDir, { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const nb = new DatabaseSync(join(nebDir, 'nebula.db'))
  nb.exec(`CREATE TABLE blueprints (id TEXT PRIMARY KEY, title TEXT, project TEXT, workspace TEXT, status TEXT, deleted_at INTEGER, created_at INTEGER, updated_at INTEGER);
    CREATE TABLE blueprint_nodes (id TEXT PRIMARY KEY, blueprint_id TEXT, parent_id TEXT, ord INTEGER, title TEXT, content TEXT, level TEXT, importance INTEGER, keywords TEXT, project TEXT, subcategory TEXT, goal TEXT, memory_id TEXT, adopt INTEGER, created_at INTEGER, updated_at INTEGER);`)
  const insBp = nb.prepare(
    'INSERT INTO blueprints (id,title,project,workspace,status,deleted_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
  )
  const insNode = nb.prepare(
    'INSERT INTO blueprint_nodes (id,blueprint_id,title,content,memory_id) VALUES (?,?,?,?,?)',
  )
  insBp.run('bp-live', '草稿甲', '', wsD, 'draft', 0, 1, 1)
  insNode.run('node-live-1', 'bp-live', '部署笔记', `里面粘了 token：${KEY2}`, '')
  insBp.run('bp-gone', '已删草稿', '', wsD, 'draft', 17, 1, 1)
  insNode.run('node-gone-1', 'bp-gone', '删掉的', KEY2, '')
  insBp.run('bp-other', '别人的草稿', '', join(tmp, 'ws-other'), 'draft', 0, 1, 1)
  insNode.run('node-other-1', 'bp-other', '别的', KEY2, '')
  insBp.run('bp-title', '标题藏 key', '', wsD, 'draft', 0, 1, 1)
  insNode.run('node-title-1', 'bp-title', `key ${KEY2}`, '正文干净', '')
  insBp.run('bp-adopt', '已采纳', '', wsD, 'draft', 0, 1, 1)
  insNode.run('node-adopt-1', 'bp-adopt', '采纳后的', `token ${KEY2}`, 'factfromdraft01')
  nb.close()

  const { audit } = cleanState()
  const out = String(await audit.execute({ scope: 'secret' }, execD))
  const f = jsonOf(out)?.findings ?? []
  const drafts = f.filter((x) => x.code === 'secret_in_draft')
  const ev = drafts.map((x) => x.evidence)
  check('M1 草稿里的密钥被点名：正文两条 + 标题一条', drafts.length === 3, JSON.stringify(ev))
  check('M2 审计不回显草稿里的密钥', !out.includes(KEY2) && !out.includes('ABCDEFGHIJ'), out.split('\n')[0])
  check(
    'M3 已删草稿与别的工作区不报',
    !ev.some((x) => x.includes('node-gone-1') || x.includes('node-other-1')),
    JSON.stringify(ev),
  )
  check(
    'M4 草稿建议不改正文：未采纳的不给工具、已采纳的指向 memory_read',
    drafts.find((x) => x.evidence.includes('node-live-1'))?.suggestedTool === '' &&
      drafts.find((x) => x.evidence.includes('node-adopt-1'))?.suggestedTool === 'memory_read' &&
      drafts.find((x) => x.evidence.includes('node-adopt-1'))?.suggestedArgs?.id === 'factfromdraft01',
    JSON.stringify(drafts.map((x) => `${x.evidence} → ${x.suggestedTool ?? '无'}`)),
  )
  check(
    'M5 等级 medium，且说明「发布后才进记忆库」',
    drafts.every((x) => x.severity === 'medium') && /发布/.test(String(drafts[0]?.detail)),
    `${drafts[0]?.severity} / ${drafts[0]?.detail}`,
  )
}

// ── 十一、扫完要关句柄（0.59.6）：句柄留到进程死，Windows 上文件就改不了名 ──────
// 两个 secret 域都是 openReadOnly 直接开库；漏一次 close 不会当场报错，只会让这个库在
// 插件整个生命周期里被钉住（改不了名、删不掉、WAL 回收不了）。这一节钉三件事：
// ① 代码里只许走 withReadOnly（它自带 finally）；② 那条 finally 真的 close；
// ③ 跑完两次后文件能改名——Windows 是唯一能证明这件事的平台，其它平台这条恒过（条数才不随机器变）。
{
  const src = readFileSync(join(root, 'lib/macro/defs/audit.js'), 'utf8')
  check(
    'N1 审计不再裸开只读库：一律走 withReadOnly',
    !/openReadOnly\s*\(/.test(src) && /withReadOnly\s*\(/.test(src),
    (src.match(/openReadOnly\s*\(/g) || []).length + ' 处裸调用',
  )
  const snap = readFileSync(join(root, 'lib/macro/snapshot.js'), 'utf8')
  const body = snap.slice(snap.indexOf('export function withReadOnly'))
  check(
    'N2 withReadOnly 用 finally 关库（不是"记得在每个出口关"）',
    /try\s*\{[\s\S]*?\}\s*finally\s*\{[\s\S]*?\.close\(\)/.test(body.slice(0, body.indexOf('\n}\n') + 3)),
    'finally 缺失时这里读不到 close()',
  )

  const nebFile = join(process.env.DSH_HOME, 'memory-nebula', 'nebula.db')
  // N3 要一个**真的存在** memory.db 的工作区：草稿那一节（wsD）没有建库。
  const wsH = join(tmp, 'ws-handle')
  mkdirSync(join(wsH, '.dsh-meow'), { recursive: true })
  const wsFile = join(wsH, '.dsh-meow', 'memory.db')
  const hdb = new (await import('node:sqlite')).DatabaseSync(wsFile)
  hdb.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT)')
  hdb.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('facthandle001', 'active', '普通正文')
  hdb.close()

  const execH = { agent: { session: { header: { cwd: wsH } } } }
  const run = async () => String(await cleanState().audit.execute({ scope: 'secret' }, execH))
  await run()
  await run()

  const renameBack = (file) => {
    renameSync(file, `${file}.moved`)
    renameSync(`${file}.moved`, file)
  }
  let nebOk = true
  let memOk = true
  let why = ''
  try {
    renameBack(nebFile)
  } catch (err) {
    nebOk = false
    why += `侧车：${String(err?.message ?? err)}`
  }
  try {
    renameBack(wsFile)
  } catch (err) {
    memOk = false
    why += ` 记忆库：${String(err?.message ?? err)}`
  }
  // 非 win32 上「打开着的文件也能改名」，这条判据在那边恒过——但照样跑、照样记一条，
  // 断言数才不随机器变（0.59.2 的教训）。
  const platformNote = process.platform === 'win32' ? 'win32 实测' : '非 win32 恒过（POSIX 允许改名）'
  check('N3 扫两轮后侧车库能改名（句柄已释放）', nebOk, nebOk ? platformNote : why)
  check('N4 扫两轮后记忆库能改名（句柄已释放）', memOk, memOk ? platformNote : why)
}

// ── 十二、上限要出声（0.59.7）：库比上限大时，「0 条」不能冒充「全库干净」 ─────
// 两个 secret 域都是 `LIMIT 2000`。超限时后面的条目根本没看，回执却跟「扫干净了」
// 长得一样。这一节钉四件事：① 超限补 secret_scan_truncated 并写清没看几条；
// ② 截断不吞命中（前 2000 条里的密钥照样报）；③ 没超限时不许出现这条；
// ④ 草稿侧也出声，且说清那是草稿。
{
  const wsCap = join(tmp, 'ws-cap')
  mkdirSync(join(wsCap, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const CAP_KEY = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  const cap = new DatabaseSync(join(wsCap, '.dsh-meow', 'memory.db'))
  cap.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT)')
  const insCap = cap.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)')
  cap.exec('BEGIN')
  insCap.run('factcaptured0', 'active', `第一行就有 key：${CAP_KEY}`)
  for (let i = 0; i < 2005; i += 1) insCap.run(`factcap${String(i).padStart(6, '0')}`, 'active', '干净的正文')
  cap.exec('COMMIT')
  cap.close()

  const neb = new DatabaseSync(join(process.env.DSH_HOME, 'memory-nebula', 'nebula.db'))
  neb
    .prepare(
      'INSERT INTO blueprints (id,title,project,workspace,status,deleted_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
    )
    .run('bp-cap', '超限草稿', '', wsCap, 'draft', 0, 1, 1)
  const insNodeCap = neb.prepare(
    'INSERT INTO blueprint_nodes (id,blueprint_id,title,content,memory_id) VALUES (?,?,?,?,?)',
  )
  neb.exec('BEGIN')
  for (let i = 0; i < 2003; i += 1) insNodeCap.run(`nodecap${String(i).padStart(6, '0')}`, 'bp-cap', '', '干净草稿', '')
  neb.exec('COMMIT')
  neb.close()

  const execCap = { agent: { session: { header: { cwd: wsCap } } } }
  const { audit } = cleanState()
  const outCap = String(await audit.execute({ scope: 'secret' }, execCap))
  const fc = jsonOf(outCap)?.findings ?? []
  const memCap = fc.find((x) => x.code === 'secret_scan_truncated' && /记忆库/.test(String(x.detail)))
  const draftCap = fc.find((x) => x.code === 'secret_scan_truncated' && /草稿/.test(String(x.detail)))
  check(
    'O1 记忆库超上限时补一条「没看完」，并写清没看几条',
    Boolean(memCap) && /未看 6 条/.test(String(memCap?.evidence)),
    JSON.stringify(fc.map((x) => `${x.code}·${x.evidence}`)),
  )
  check(
    'O2 截断不吞命中：上限内的密钥照样报',
    fc.some((x) => x.code === 'secret_in_memory' && x.evidence.startsWith('factcaptured0 ')),
    JSON.stringify(fc.map((x) => x.code)),
  )
  check(
    'O3 草稿侧也出声，且说清是蓝图草稿（未看 3 条）',
    Boolean(draftCap) && /未看 3 条/.test(String(draftCap?.evidence)) && draftCap?.severity === 'low',
    `${draftCap?.detail ?? '缺'}`,
  )

  const wsSmall = join(tmp, 'ws-small')
  mkdirSync(join(wsSmall, '.dsh-meow'), { recursive: true })
  const small = new DatabaseSync(join(wsSmall, '.dsh-meow', 'memory.db'))
  small.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT)')
  small.prepare('INSERT INTO fact (id, status, content) VALUES (?, ?, ?)').run('factsmall0001', 'active', '干净')
  small.close()
  const outSmall = String(
    await audit.execute({ scope: 'secret' }, { agent: { session: { header: { cwd: wsSmall } } } }),
  )
  check(
    'O4 没超上限时不许出现截断提示',
    !(jsonOf(outSmall)?.findings ?? []).some((x) => x.code === 'secret_scan_truncated'),
    JSON.stringify((jsonOf(outSmall)?.findings ?? []).map((x) => x.code)),
  )
}

// ── 十三、上限之内先看最新的（0.59.8）：切一段要切得有道理 ───────────────────
// 只来得及看 2000 条时，按 rowid 随便切一段没有意义；按 updated_at 倒序至少保证
// 「刚写进来的都看过，没看的都是更早的」。这三条钉住顺序真的生效——旧两条带密钥、
// 且**先插入**（rowid 在前），如果 ORDER BY 失效退回原顺序，它们必然被扫到、判据转红。
{
  const wsOrder = join(tmp, 'ws-order')
  mkdirSync(join(wsOrder, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const KEY_OLD = 'AKIAIOSFODNN7EXAMPLE'
  const KEY_NEW = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  const ord = new DatabaseSync(join(wsOrder, '.dsh-meow', 'memory.db'))
  ord.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated_at INTEGER)')
  const insOrd = ord.prepare('INSERT INTO fact (id, status, content, updated_at) VALUES (?, ?, ?, ?)')
  ord.exec('BEGIN')
  insOrd.run('factold0001', 'active', `最旧的一条：${KEY_OLD}`, 1)
  insOrd.run('factold0002', 'active', `次旧的一条：${KEY_OLD}`, 2)
  for (let i = 0; i < 2000; i += 1) insOrd.run(`factnew${String(i).padStart(4, '0')}`, 'active', '干净的正文', 100 + i)
  insOrd.run('factnewest99', 'active', `最新的一条：${KEY_NEW}`, 9999)
  ord.exec('COMMIT')
  ord.close()

  const neb2 = new DatabaseSync(join(process.env.DSH_HOME, 'memory-nebula', 'nebula.db'))
  neb2
    .prepare(
      'INSERT INTO blueprints (id,title,project,workspace,status,deleted_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
    )
    .run('bp-order', '顺序草稿', '', wsOrder, 'draft', 0, 1, 1)
  const insNodeOrd = neb2.prepare(
    'INSERT INTO blueprint_nodes (id,blueprint_id,title,content,memory_id,updated_at) VALUES (?,?,?,?,?,?)',
  )
  neb2.exec('BEGIN')
  insNodeOrd.run('nodeold0001', 'bp-order', '', `旧草稿：${KEY_OLD}`, '', 1)
  insNodeOrd.run('nodeold0002', 'bp-order', '', `旧草稿：${KEY_OLD}`, '', 2)
  for (let i = 0; i < 2000; i += 1) insNodeOrd.run(`nodenew${String(i).padStart(4, '0')}`, 'bp-order', '', '干净草稿', '', 100 + i)
  neb2.exec('COMMIT')
  neb2.close()

  const { audit } = cleanState()
  const outOrder = String(
    await audit.execute({ scope: 'secret' }, { agent: { session: { header: { cwd: wsOrder } } } }),
  )
  const fo = jsonOf(outOrder)?.findings ?? []
  const ids = fo.map((x) => `${x.code}·${x.evidence}`)
  check(
    'P1 上限之内先看最新的：最旧两条（带密钥）不在回执里',
    !fo.some((x) => /factold000[12]/.test(String(x.evidence))),
    JSON.stringify(ids),
  )
  check(
    'P2 最新那条的密钥照样报（不是整层跳过）',
    fo.some((x) => x.code === 'secret_in_memory' && /factnewest99/.test(String(x.evidence))),
    JSON.stringify(ids),
  )
  check(
    'P3 草稿侧也按更新切：最旧两条不报、未看 2 条',
    !fo.some((x) => /nodeold000[12]/.test(String(x.evidence))) &&
      fo.some((x) => x.code === 'secret_scan_truncated' && /草稿/.test(String(x.detail)) && /未看 2 条/.test(String(x.evidence))),
    JSON.stringify(ids),
  )
}

// ── 十四、没轮到的那一半落在哪些项目（0.59.9）：截断要说得出「该先看哪儿」 ──
// 只说「还有 6 条没看」还是要人去翻；把没看的那部分按项目数一遍，才知道先查哪儿。
// 这两条钉住分布是按「同一条 ORDER BY 的补集」算的，不是拿全库分组糊弄。
{
  const wsHot = join(tmp, 'ws-hot')
  mkdirSync(join(wsHot, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const hotdb = new DatabaseSync(join(wsHot, '.dsh-meow', 'memory.db'))
  hotdb.exec(
    'CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated_at INTEGER, project TEXT)',
  )
  const insHot = hotdb.prepare(
    'INSERT INTO fact (id, status, content, updated_at, project) VALUES (?, ?, ?, ?, ?)',
  )
  hotdb.exec('BEGIN')
  for (let i = 0; i < 2000; i += 1) {
    insHot.run(`factseen${String(i).padStart(4, '0')}`, 'active', '干净', 100 + i, 'seen-proj')
  }
  insHot.run('factunseen1', 'active', '干净', 1, 'projA')
  insHot.run('factunseen2', 'active', '干净', 2, 'projA')
  insHot.run('factunseen3', 'active', '干净', 3, 'projA')
  insHot.run('factunseen4', 'active', '干净', 4, 'projA')
  insHot.run('factunseen5', 'active', '干净', 5, '')
  insHot.run('factunseen6', 'active', '干净', 6, '')
  hotdb.exec('COMMIT')
  hotdb.close()

  const neb3 = new DatabaseSync(join(process.env.DSH_HOME, 'memory-nebula', 'nebula.db'))
  const insBp = neb3.prepare(
    'INSERT INTO blueprints (id,title,project,workspace,status,deleted_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
  )
  insBp.run('bp-hota', '热点草稿A', 'projA', wsHot, 'draft', 0, 1, 1)
  insBp.run('bp-hotb', '热点草稿B', 'projB', wsHot, 'draft', 0, 1, 1)
  const insNodeHot = neb3.prepare(
    'INSERT INTO blueprint_nodes (id,blueprint_id,title,content,memory_id,updated_at) VALUES (?,?,?,?,?,?)',
  )
  neb3.exec('BEGIN')
  for (let i = 0; i < 2000; i += 1) {
    insNodeHot.run(`nodehotseen${String(i).padStart(4, '0')}`, 'bp-hotb', '', '干净草稿', '', 100 + i)
  }
  for (let i = 1; i <= 4; i += 1) insNodeHot.run(`nodehotunseen${i}`, 'bp-hota', '', '干净草稿', '', i)
  neb3.exec('COMMIT')
  neb3.close()

  const { audit } = cleanState()
  const outHot = String(
    await audit.execute({ scope: 'secret' }, { agent: { session: { header: { cwd: wsHot } } } }),
  )
  const fh = jsonOf(outHot)?.findings ?? []
  const memHot = fh.find((x) => x.code === 'secret_scan_truncated' && /记忆库/.test(String(x.detail)))
  const draftHot = fh.find((x) => x.code === 'secret_scan_truncated' && /草稿/.test(String(x.detail)))
  check(
    'Q1 记忆库截断说清没看的那几条分属哪些项目',
    /未看 6 条/.test(String(memHot?.evidence)) &&
      /projA 4/.test(String(memHot?.evidence)) &&
      /未归属 2/.test(String(memHot?.evidence)),
    String(memHot?.evidence),
  )
  check(
    'Q2 草稿截断同样按项目数（项目名取自蓝图，不是节点）',
    /未看 4 条/.test(String(draftHot?.evidence)) && /projA 4/.test(String(draftHot?.evidence)),
    String(draftHot?.evidence),
  )
}

// ── 十五（续）、未看分布超过三个项目：未列的项目数也要说（P287） ──────────────
{
  const wsHot2 = join(tmp, 'ws-hot2')
  mkdirSync(join(wsHot2, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const hotdb2 = new DatabaseSync(join(wsHot2, '.dsh-meow', 'memory.db'))
  hotdb2.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated_at INTEGER, project TEXT)')
  const insHot2 = hotdb2.prepare('INSERT INTO fact (id, status, content, updated_at, project) VALUES (?, ?, ?, ?, ?)')
  hotdb2.exec('BEGIN')
  for (let i = 0; i < 2000; i += 1) {
    insHot2.run(`factseen2${String(i).padStart(4, '0')}`, 'active', '干净', 100 + i, 'seen')
  }
  let mi = 0
  for (const [name, n] of [['projA', 4], ['projB', 3], ['projC', 2], ['projD', 1], ['projE', 1]]) {
    for (let i = 0; i < n; i += 1) insHot2.run(`factunseen2${mi += 1}`, 'active', '干净', mi, name)
  }
  hotdb2.exec('COMMIT')
  hotdb2.close()

  const neb5 = new DatabaseSync(join(process.env.DSH_HOME, 'memory-nebula', 'nebula.db'))
  const insBp5 = neb5.prepare(
    'INSERT INTO blueprints (id,title,project,workspace,status,deleted_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
  )
  insBp5.run('bp-hot2-seen', '热点草稿', 'seen', wsHot2, 'draft', 0, 1, 1)
  const dist5 = [['projA', 4], ['projB', 3], ['projC', 2], ['projD', 1], ['projE', 1]]
  for (const [name] of dist5) insBp5.run(`bp-hot2-${name}`, name, name, wsHot2, 'draft', 0, 1, 1)
  const insNode5 = neb5.prepare(
    'INSERT INTO blueprint_nodes (id,blueprint_id,title,content,memory_id,updated_at) VALUES (?,?,?,?,?,?)',
  )
  neb5.exec('BEGIN')
  for (let i = 0; i < 2000; i += 1) {
    insNode5.run(`nodehotseen2${String(i).padStart(4, '0')}`, 'bp-hot2-seen', '', '干净草稿', '', 100 + i)
  }
  let ni = 0
  for (const [name, n] of dist5) {
    for (let i = 0; i < n; i += 1) insNode5.run(`nodehotunseen2${ni += 1}`, `bp-hot2-${name}`, '', '干净草稿', '', ni)
  }
  neb5.exec('COMMIT')
  neb5.close()

  const { audit } = cleanState()
  const outHot2 = String(
    await audit.execute({ scope: 'secret' }, { agent: { session: { header: { cwd: wsHot2 } } } }),
  )
  const fh2 = jsonOf(outHot2)?.findings ?? []
  const memHot2 = fh2.find((x) => x.code === 'secret_scan_truncated' && /记忆库/.test(String(x.detail)))
  const draftHot2 = fh2.find((x) => x.code === 'secret_scan_truncated' && /草稿/.test(String(x.detail)))
  check(
    'P287a 记忆库未看分布超过 3 个项目时，写清未列几个、共几个项目',
    /未看 11 条/.test(String(memHot2?.evidence)) &&
      /projA 4、projB 3、projC 2/.test(String(memHot2?.evidence)) &&
      /共 5 个项目，只列了前 3 个，另有 2 个没列/.test(String(memHot2?.evidence)),
    String(memHot2?.evidence),
  )
  check(
    'P287b 草稿侧未看分布超过 3 个项目时，同样写清未列项目数',
    /未看 11 条/.test(String(draftHot2?.evidence)) &&
      /projA 4、projB 3、projC 2/.test(String(draftHot2?.evidence)) &&
      /共 5 个项目，只列了前 3 个，另有 2 个没列/.test(String(draftHot2?.evidence)),
    String(draftHot2?.evidence),
  )
}

// ── 十五、命中太多也要有账（0.59.10）：被 limit 挤掉的命中不许从总数里消失 ──
// 0.59.7 只给「扫描上限」出声；命中条数自己撞到 limit 时，多出来的那几条此前直接丢掉、
// 连「共 N 项」都不算，读起来像「只有这么多」。这里钉住：丢掉几条要明写几条。
{
  const mkKey = (i) => `sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ01234${String(i).padStart(4, '0')}`
  const wsCap2 = join(tmp, 'ws-hitcap')
  mkdirSync(join(wsCap2, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const capdb = new DatabaseSync(join(wsCap2, '.dsh-meow', 'memory.db'))
  capdb.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated_at INTEGER, project TEXT)')
  const insCap = capdb.prepare('INSERT INTO fact (id, status, content, updated_at, project) VALUES (?, ?, ?, ?, ?)')
  capdb.exec('BEGIN')
  for (let i = 1; i <= 30; i += 1) {
    insCap.run(`factcap${String(i).padStart(4, '0')}`, 'active', `导出脚本里粘进来的 key：${mkKey(i)}`, i, 'projCap')
  }
  capdb.exec('COMMIT')
  capdb.close()

  const { audit } = cleanState()
  const outCap = String(await audit.execute({ scope: 'secret', limit: 5 }, { agent: { session: { header: { cwd: wsCap2 } } } }))
  const fcap = jsonOf(outCap)?.findings ?? []
  const capped = fcap.find((x) => x.code === 'secret_hits_capped')
  const hitsCap = fcap.filter((x) => x.code === 'secret_in_memory')
  check(
    'R1 命中超过 limit 时明写「未列几条」，且已列条数真的让了位',
    /命中 30 条/.test(String(capped?.evidence)) &&
      /已列 4 条/.test(String(capped?.evidence)) &&
      /未列 26 条/.test(String(capped?.evidence)) &&
      hitsCap.length === 4,
    `${String(capped?.evidence)}｜实际列出 ${hitsCap.length} 条`,
  )
  const outBig = String(await audit.execute({ scope: 'secret', limit: 50 }, { agent: { session: { header: { cwd: wsCap2 } } } }))
  const fbig = jsonOf(outBig)?.findings ?? []
  check(
    'R2 limit 够大时这条消失，30 条全部列出',
    !fbig.some((x) => x.code === 'secret_hits_capped') && fbig.filter((x) => x.code === 'secret_in_memory').length === 30,
    JSON.stringify(fbig.map((x) => x.code)),
  )

  // 草稿侧同一条规则：项目名取自蓝图，节点本身不带项目。
  const wsCapDraft = join(tmp, 'ws-hitcap-draft')
  mkdirSync(join(wsCapDraft, '.dsh-meow'), { recursive: true })
  const neb4 = new DatabaseSync(join(process.env.DSH_HOME, 'memory-nebula', 'nebula.db'))
  neb4
    .prepare('INSERT INTO blueprints (id,title,project,workspace,status,deleted_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('bp-hitcap', '命中草稿', 'projDraft', wsCapDraft, 'draft', 0, 1, 1)
  const insNodeCap = neb4.prepare('INSERT INTO blueprint_nodes (id,blueprint_id,title,content,memory_id,updated_at) VALUES (?,?,?,?,?,?)')
  neb4.exec('BEGIN')
  for (let i = 1; i <= 30; i += 1) {
    insNodeCap.run(`nodecap${String(i).padStart(4, '0')}`, 'bp-hitcap', '', `草稿里贴进来的 key：${mkKey(i)}`, '', i)
  }
  neb4.exec('COMMIT')
  neb4.close()
  const outCapD = String(await audit.execute({ scope: 'secret', limit: 5 }, { agent: { session: { header: { cwd: wsCapDraft } } } }))
  const fcapD = jsonOf(outCapD)?.findings ?? []
  const cappedD = fcapD.find((x) => x.code === 'secret_hits_capped')
  check(
    'R3 草稿侧同样明写未列条数（不按蓝图折叠、不静默丢）',
    /命中 30 条/.test(String(cappedD?.evidence)) && /未列 26 条/.test(String(cappedD?.evidence)),
    String(cappedD?.evidence),
  )
}

// ── 九、scope 给错名字：说「没查」，不许静默按 all 跑（P58） ────────────────────
{
  const ws58 = join(tmp, 'ws-p58')
  mkdirSync(ws58, { recursive: true })
  const { audit } = cleanState()
  const exec58 = { agent: { session: { header: { cwd: ws58 } } } }
  const bad = String(await audit.execute({ scope: 'secrets' }, exec58))
  check(
    'P58a scope 拼错时明说「一条都没查」，不静默按 all 跑',
    bad.includes('一条都没查') && bad.includes('secrets') && bad.includes('all'),
    bad.split('\n')[0].slice(0, 120),
  )
  check('P58b 拼错 scope 不回 findings（不是「查过没发现问题」）', !bad.includes('宏记忆｜审计'), bad.split('\n')[0].slice(0, 80))
  const good = String(await audit.execute({ scope: 'secret' }, exec58))
  check('P58c 正确的 scope 照常出结果（合法路径没被堵）', good.includes('宏记忆｜审计'), good.split('\n')[0].slice(0, 80))
}

// ── 十、limit 夹值要说出来（P87） ────────────────────────────────────────────
{
  const ws87 = join(tmp, 'ws-p87')
  mkdirSync(ws87, { recursive: true })
  const { audit } = cleanState()
  const exec87 = { agent: { session: { header: { cwd: ws87 } } } }
  const nan = String(await audit.execute({ scope: 'budget', limit: 'abc' }, exec87))
  check('P87a limit 非数字：说「不是数字」并按默认 12 项', nan.includes('不是数字') && nan.includes('默认 12 项'), nan.split('\n').slice(-1)[0].slice(0, 100))
  const low = String(await audit.execute({ scope: 'budget', limit: -3 }, exec87))
  check('P87b limit 负数：说「至少 1 项」', low.includes('至少 1 项'), low.split('\n').slice(-1)[0].slice(0, 100))
  const high = String(await audit.execute({ scope: 'budget', limit: 999 }, exec87))
  check('P87c limit 超上限：说「最多 50 项」', high.includes('最多 50 项'), high.split('\n').slice(-1)[0].slice(0, 100))
  const ok5 = String(await audit.execute({ scope: 'budget', limit: 5 }, exec87))
  check('P87d 合法 limit 不许多话', !ok5.includes('不是数字') && !ok5.includes('按 5 项算'), ok5.split('\n').slice(-1)[0].slice(0, 100))
}

// ── 十一、limit=1 时命中和「没扫完」都得在（P265） ──────────────────────────
// capScopeFindings 给「没扫完」留了一格，又给「命中太多」补一条，可最后主流程还要
// slice(0, limit)。limit=1 时两条 low 汇总里只剩前一条，high 的密钥命中被挤没，
// 回执却写「先列最重的 1 项」。这里钉住单条额度下高等级命中不能被吞，数字也不能丢。
{
  const ws265 = join(tmp, 'ws-p265')
  mkdirSync(join(ws265, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const db265 = new DatabaseSync(join(ws265, '.dsh-meow', 'memory.db'))
  db265.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated_at INTEGER, project TEXT)')
  const ins265 = db265.prepare('INSERT INTO fact (id, status, content, updated_at, project) VALUES (?, ?, ?, ?, ?)')
  db265.exec('BEGIN')
  ins265.run('facthit0001', 'active', '第一条密钥：ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 9002, 'proj')
  ins265.run('facthit0002', 'active', '第二条密钥：sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 9001, 'proj')
  for (let i = 0; i < 2004; i += 1) ins265.run(`factclean${String(i).padStart(4, '0')}`, 'active', '干净的正文', i, 'proj')
  db265.exec('COMMIT')
  db265.close()

  const { audit } = cleanState()
  const exec265 = { agent: { session: { header: { cwd: ws265 } } } }
  const out265 = String(await audit.execute({ scope: 'secret', limit: 1 }, exec265))
  const f265 = jsonOf(out265)?.findings ?? []
  check(
    'P265a limit=1 且有条目未扫时，先列高等级密钥命中而不是只留截断提示',
    f265.length === 1 && f265[0]?.code === 'secret_in_memory' && f265[0]?.severity === 'high' && /facthit0001/.test(String(f265[0]?.evidence)),
    JSON.stringify(f265.map((x) => `${x.severity}:${x.code}·${x.evidence}`)),
  )
  check(
    'P265b 这一条同时交代未扫条数与未列命中条数',
    /未扫 6 条/.test(String(f265[0]?.evidence)) &&
      /未列命中 1 条/.test(String(f265[0]?.evidence)) &&
      !out265.includes('共 2 项') &&
      out265.includes('共 1 项'),
    `${String(f265[0]?.evidence)}｜${out265.split('\n').find((x) => x.includes('只读诊断')) ?? ''}`,
  )

  const one = new DatabaseSync(join(ws265, '.dsh-meow', 'memory.db'))
  one.prepare('UPDATE fact SET content = ? WHERE id = ?').run('干净的正文', 'facthit0002')
  one.close()
  const out265c = String(await audit.execute({ scope: 'secret', limit: 1 }, exec265))
  const f265c = jsonOf(out265c)?.findings ?? []
  check(
    'P265c 只有一条命中时仍列高等级命中并注明未扫 6 条，不编造未列命中',
    f265c.length === 1 &&
      f265c[0]?.code === 'secret_in_memory' &&
      f265c[0]?.severity === 'high' &&
      /未扫 6 条/.test(String(f265c[0]?.evidence)) &&
      !/未列命中/.test(String(f265c[0]?.evidence)),
    JSON.stringify(f265c.map((x) => `${x.severity}:${x.code}·${x.evidence}`)),
  )
}

// ── 十二、limit=2 时同样不许把高等级命中挤没（P266） ────────────────────────
// P265 只补了 limit=1：limit=2 且有条目未扫、命中不少于两条时，给「未扫」留一格后
// 只剩一条命中，又为「未列命中」让位 pop 掉，最后只塞两条 low 汇总，high 全消失。
{
  const ws266 = join(tmp, 'ws-p266')
  mkdirSync(join(ws266, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const db266 = new DatabaseSync(join(ws266, '.dsh-meow', 'memory.db'))
  db266.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated_at INTEGER, project TEXT)')
  const ins266 = db266.prepare('INSERT INTO fact (id, status, content, updated_at, project) VALUES (?, ?, ?, ?, ?)')
  db266.exec('BEGIN')
  ins266.run('facthit0001', 'active', '第一条密钥：ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 9002, 'proj')
  ins266.run('facthit0002', 'active', '第二条密钥：sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 9001, 'proj')
  for (let i = 0; i < 2004; i += 1) ins266.run(`factclean${String(i).padStart(4, '0')}`, 'active', '干净的正文', i, 'proj')
  db266.exec('COMMIT')
  db266.close()

  const { audit } = cleanState()
  const exec266 = { agent: { session: { header: { cwd: ws266 } } } }
  const out266 = String(await audit.execute({ scope: 'secret', limit: 2 }, exec266))
  const f266 = jsonOf(out266)?.findings ?? []
  check(
    'P266a limit=2 且有条目未扫、两条命中时，先列高等级命中而不是只剩两条汇总',
    f266.length === 2 &&
      f266[0]?.code === 'secret_in_memory' &&
      f266[0]?.severity === 'high' &&
      /facthit0001/.test(String(f266[0]?.evidence)),
    JSON.stringify(f266.map((x) => `${x.severity}:${x.code}·${x.evidence}`)),
  )
  check(
    'P266b 第二条同时交代未扫条数、命中总数与未列命中条数',
    f266.length === 2 &&
      /未看 6 条/.test(String(f266[1]?.evidence)) &&
      /命中 2 条/.test(String(f266[1]?.evidence)) &&
      /已列 1 条/.test(String(f266[1]?.evidence)) &&
      /未列 1 条/.test(String(f266[1]?.evidence)) &&
      out266.includes('共 2 项') &&
      !out266.includes('共 3 项'),
    `${String(f266[1]?.evidence)}｜${out266.split('\n').find((x) => x.includes('只读诊断')) ?? ''}`,
  )
  const out266c = String(await audit.execute({ scope: 'secret', limit: 3 }, exec266))
  const f266c = jsonOf(out266c)?.findings ?? []
  check(
    'P266c limit=3 正对照：两条命中都列出，另有截断说明，不编造未列命中',
    f266c.length === 3 &&
      f266c.filter((x) => x.code === 'secret_in_memory').length === 2 &&
      /未看 6 条/.test(String(f266c[2]?.evidence)) &&
      !/未列/.test(String(f266c[2]?.evidence)),
    JSON.stringify(f266c.map((x) => `${x.severity}:${x.code}·${x.evidence}`)),
  )
}

// ── 十三、错边账超过 8 对：建议要带全可见对，带不全的要说还剩多少（P268） ────
{
  const ws268 = join(tmp, 'ws-p268')
  mkdirSync(join(ws268, '.dsh-meow'), { recursive: true })
  const file268 = Store.neighborSuspectPath(ws268)
  mkdirSync(join(file268, '..'), { recursive: true })
  const edges268 = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => {
    const a = `aaaa${String(i).padStart(4, '0')}`
    const b = `bbbb${String(i).padStart(4, '0')}`
    return [`${a}|${b}`, { n: 3 + i, first: 2, last: 5 }]
  }))
  const exec268 = { agent: { session: { header: { cwd: ws268 } } } }
  const hit268 = async (args, ex = exec268) => {
    const out = String(await cleanState().audit.execute({ scope: 'links', ...args }, ex))
    return (jsonOf(out)?.findings ?? []).find((x) => x.code === 'suspect_edges')
  }

  writeFileSync(file268, JSON.stringify({ v: 1, round: 5, edges: edges268(10) }), 'utf8')
  const hit268a = await hit268({ limit: 20 })
  check(
    'P268a 10 对错边时建议带全 10 对，不再硬顶 8 对',
    hit268a?.suggestedArgs?.pairs?.length === 10,
    JSON.stringify(hit268a?.suggestedArgs?.pairs?.length),
  )
  check(
    'P268b 十对全带进建议时 verifyBy 仍说确认 suspect_edges 消失',
    /确认 suspect_edges 消失/.test(String(hit268a?.verifyBy)),
    String(hit268a?.verifyBy),
  )

  writeFileSync(file268, JSON.stringify({ v: 1, round: 5, edges: edges268(22) }), 'utf8')
  const hit268c = await hit268({ limit: 50 })
  check(
    'P268c 22 对时建议只带 20 对（单次上限）并交代还剩 2 对',
    hit268c?.suggestedArgs?.pairs?.length === 20 &&
      /还有 2 对/.test(String(hit268c?.detail)) &&
      /只剩 2 对|还剩 2 对/.test(String(hit268c?.verifyBy)),
    `${hit268c?.suggestedArgs?.pairs?.length}｜${hit268c?.detail}｜${hit268c?.verifyBy}`,
  )

  writeFileSync(file268, JSON.stringify({ v: 1, round: 5, edges: edges268(15) }), 'utf8')
  const hit268d = await hit268({ limit: 12 })
  check(
    'P268d limit=12 带 12 对并说明还剩 3 对，verifyBy 不承诺全部消失',
    hit268d?.suggestedArgs?.pairs?.length === 12 &&
      /还有 3 对/.test(String(hit268d?.detail)) &&
      /只剩 3 对|还剩 3 对/.test(String(hit268d?.verifyBy)) &&
      !/确认 suspect_edges 消失/.test(String(hit268d?.verifyBy)),
    `${hit268d?.suggestedArgs?.pairs?.length}｜${hit268d?.detail}｜${hit268d?.verifyBy}`,
  )

  writeFileSync(file268, JSON.stringify({ v: 1, round: 5, edges: edges268(11) }), 'utf8')
  const exec268hidden = {
    agent: { session: { header: { cwd: ws268 } } },
    visibility: { hidden: new Set(['aaaa0000']) },
  }
  const hit268e = await hit268({ limit: 20 }, exec268hidden)
  check(
    'P268e 夹一对 private 时只建议可见的 10 对，并交代还有 1 对不可见',
    hit268e?.suggestedArgs?.pairs?.length === 10 &&
      !JSON.stringify(hit268e?.suggestedArgs).includes('aaaa0000') &&
      /另有 1 对/.test(String(hit268e?.detail)) &&
      /1 对/.test(String(hit268e?.verifyBy)),
    `${hit268e?.suggestedArgs?.pairs?.length}｜${hit268e?.detail}｜${hit268e?.verifyBy}`,
  )

  writeFileSync(file268, JSON.stringify({ v: 1, round: 5, edges: edges268(2) }), 'utf8')
  const exec268allHidden = {
    agent: { session: { header: { cwd: ws268 } } },
    visibility: { hidden: new Set(['aaaa0000', 'aaaa0001']) },
  }
  const hit268f = await hit268({ limit: 20 }, exec268allHidden)
  check(
    'P268f 全部错边都在 private 里时不建议空 mute，改让稍后再查并说明 2 对不可见',
    hit268f?.suggestedTool === 'memory_audit' &&
      hit268f?.suggestedArgs?.scope === 'links' &&
      hit268f?.requiresConfirmation === false &&
      /2 对/.test(String(hit268f?.detail)) &&
      !JSON.stringify(hit268f).includes('aaaa0000'),
    `${hit268f?.suggestedTool}｜${JSON.stringify(hit268f?.suggestedArgs)}｜${hit268f?.detail}`,
  )
}

// ── 十三b、错边账短 id × 生产完整 hidden：private 对不许漏出（P389） ─────────
{
  const ws389 = join(tmp, 'ws-p389')
  mkdirSync(join(ws389, '.dsh-meow'), { recursive: true })
  const file389 = Store.neighborSuspectPath(ws389)
  mkdirSync(join(file389, '..'), { recursive: true })
  const fullA389 = '0mp389aa-' + '1'.repeat(32)
  const fullB389 = '0mp389aa-' + '2'.repeat(32)
  const shortA389 = '0mp389aa-1'
  const shortB389 = '0mp389aa-2'
  writeFileSync(
    file389,
    JSON.stringify({ v: 1, round: 5, edges: { [`${shortA389}|${shortB389}`]: { n: 4, first: 2, last: 5 } } }),
    'utf8',
  )
  const exec389 = {
    agent: { session: { header: { cwd: ws389 } } },
    visibility: { hidden: new Set([fullA389, fullB389]) },
  }
  const out389 = String(await cleanState().audit.execute({ scope: 'links' }, exec389))
  const hit389 = (jsonOf(out389)?.findings ?? []).find((x) => x.code === 'suspect_edges')
  check('P389a 错边账仍报出 suspect_edges（不能当没问题）', Boolean(hit389), JSON.stringify(codesOf(out389)))
  const raw389 = JSON.stringify(hit389)
  check(
    'P389b 生产完整 hidden × 账里唯一短前缀：private 那对一个字都不许漏',
    Boolean(hit389) && !raw389.includes(shortA389) && !raw389.includes(shortB389),
    String(hit389?.evidence ?? raw389).slice(0, 240),
  )
  check(
    'P389c 全被 private 挡住时说明 1 对不可见，不给空 mute 建议',
    hit389?.suggestedTool === 'memory_audit' &&
      hit389?.suggestedArgs?.scope === 'links' &&
      /另有 1 对/.test(String(hit389?.detail)) &&
      /不列 id/.test(String(hit389?.evidence)),
    `${hit389?.suggestedTool}｜${hit389?.suggestedArgs?.action ?? hit389?.suggestedArgs?.scope}｜${hit389?.detail}`,
  )
}

// ── 十四、没有「未扫」时 limit=1 也不许把唯一一格让给汇总（P274） ─────────────
// 库不超过扫描上限、命中 3 条、limit=1：没有「未扫」占位，但为「未列命中」让位的 pop
// 会把唯一那条 high 命中也删掉，最后只列一条「命中 3 条、已列 0 条」的 low 汇总。
{
  const ws274 = join(tmp, 'ws-p274')
  mkdirSync(join(ws274, '.dsh-meow'), { recursive: true })
  const { DatabaseSync } = await import('node:sqlite')
  const db274 = new DatabaseSync(join(ws274, '.dsh-meow', 'memory.db'))
  db274.exec('CREATE TABLE fact (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated_at INTEGER, project TEXT)')
  const ins274 = db274.prepare('INSERT INTO fact (id, status, content, updated_at, project) VALUES (?, ?, ?, ?, ?)')
  db274.exec('BEGIN')
  ins274.run('facthit0001', 'active', '第一条密钥：ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 9003, 'proj')
  ins274.run('facthit0002', 'active', '第二条密钥：sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 9002, 'proj')
  ins274.run('facthit0003', 'active', '第三条密钥：ghp_9876543210ZYXWVUTSRQPONMLKJIHGFEDC', 9001, 'proj')
  db274.exec('COMMIT')
  db274.close()

  const { audit } = cleanState()
  const exec274 = { agent: { session: { header: { cwd: ws274 } } } }
  const out274 = String(await audit.execute({ scope: 'secret', limit: 1 }, exec274))
  const f274 = jsonOf(out274)?.findings ?? []
  check(
    'P274a limit=1 且没有未扫条目时，仍先列高等级密钥命中，不只留 low 汇总',
    f274.length === 1 &&
      f274[0]?.code === 'secret_in_memory' &&
      f274[0]?.severity === 'high' &&
      /facthit0001/.test(String(f274[0]?.evidence)) &&
      /命中 3 条；已列 1 条；未列 2 条/.test(String(f274[0]?.evidence)),
    JSON.stringify(f274.map((x) => `${x.severity}:${x.code}·${x.evidence}`)),
  )
  check(
    'P274b 这一条命中同时交代未列 2 条，总数仍是「共 1 项」',
    /另有 2 条命中没列/.test(String(f274[0]?.detail)) &&
      /另有 2 条命中未列/.test(String(f274[0]?.verifyBy)) &&
      out274.includes('共 1 项'),
    `${f274[0]?.detail}｜${f274[0]?.verifyBy}｜${out274.split('\n').find((x) => x.includes('只读诊断')) ?? ''}`,
  )
  const out274c = String(await audit.execute({ scope: 'secret', limit: 3 }, exec274))
  const f274c = jsonOf(out274c)?.findings ?? []
  check(
    'P274c limit=3 正对照：三条 high 全部列出，没有截断汇总',
    f274c.length === 3 &&
      f274c.every((x) => x.code === 'secret_in_memory' && x.severity === 'high') &&
      !f274c.some((x) => x.code === 'secret_hits_capped'),
    JSON.stringify(f274c.map((x) => `${x.severity}:${x.code}·${x.evidence}`)),
  )
}

// ── 十五、lesson 模式候选（P431） ──────────────────────────────────────────────
{
  const p431Home = mkdtempSync(join(tmpdir(), 'macro-p431-home-'))
  const p431Ws = mkdtempSync(join(tmpdir(), 'macro-p431-ws-'))
  const p431PrevHome = process.env.DSH_HOME
  process.env.DSH_HOME = p431Home
  try {
    const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
    const eng431 = await createMacroEngine({ homeDir: p431Home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
    await eng431.trust(p431Ws)
    const ex = (sessionId, agentId = 'p431-a') => ({ cwd: p431Ws, agentId, sessionId })
    const text431 = (r) => String(r?.text ?? r ?? '')
    try {
      const remDef431 = eng431.def('memory_remember')
      const audDef431 = eng431.def('memory_audit')
      check(
        'P431a schema 暴露 pattern_key，且 memory_audit 的 scope 含 patterns',
        Boolean(remDef431?.parameters?.properties?.pattern_key) &&
          remDef431.parameters.properties.pattern_key.type === 'string' &&
          Array.isArray(audDef431?.parameters?.properties?.scope?.enum) &&
          audDef431.parameters.properties.scope.enum.includes('patterns'),
        `pattern_key=${Boolean(remDef431?.parameters?.properties?.pattern_key)} scopes=${JSON.stringify(audDef431?.parameters?.properties?.scope?.enum)}`,
      )

      const inv431 = text431(
        await eng431.call(
          'memory_remember',
          { content: 'P431 非法键的课', level: 'lesson', project: 'P431', importance: 2, keywords: ['P431'], pattern_key: 'Bad Key!' },
          ex('s1'),
        ),
      )
      const fact431 = text431(
        await eng431.call(
          'memory_remember',
          { content: 'P431 非 lesson 的条', level: 'fact', project: 'P431', importance: 2, keywords: ['P431'], pattern_key: 'wrong-level' },
          ex('s1'),
        ),
      )
      const fullKw431 = Array.from({ length: 24 }, (_, i) => `k${i + 1}`)
      const cap431 = text431(
        await eng431.call(
          'memory_remember',
          { content: 'P431 关键词满的课', level: 'lesson', project: 'P431', importance: 2, keywords: fullKw431, pattern_key: 'cap-check' },
          ex('s1'),
        ),
      )
      const badKw431 = text431(
        await eng431.call(
          'memory_remember',
          { content: 'P431 keywords 不是数组', level: 'lesson', project: 'P431', importance: 2, keywords: 'P431', pattern_key: 'shape-check' },
          ex('s1'),
        ),
      )
      let db431 = null
      try {
        db431 = Meow.getDb(p431Ws, '.dsh-meow').db
      } catch {
        db431 = null
      }
      const count431 = (content) => {
        try {
          return db431 ? Number(db431.prepare('SELECT COUNT(*) AS n FROM lesson WHERE content = ?').get(content)?.n ?? 0) : -1
        } catch {
          return -1
        }
      }
      const countFact431 = (content) => {
        try {
          return db431 ? Number(db431.prepare('SELECT COUNT(*) AS n FROM fact WHERE content = ?').get(content)?.n ?? 0) : -1
        } catch {
          return -1
        }
      }
      check(
        'P431b 非法 pattern_key 在写入前拒绝',
        inv431.includes('这次没写') && count431('P431 非法键的课') === 0,
        `receipt=${inv431.slice(0, 70)} rows=${count431('P431 非法键的课')}`,
      )
      check(
        'P431c 非 lesson 不能带 pattern_key（不落库）',
        fact431.includes('只给 level="lesson"') && count431('P431 非 lesson 的条') === 0 && countFact431('P431 非 lesson 的条') === 0,
        `receipt=${fact431.slice(0, 70)} lessonRows=${count431('P431 非 lesson 的条')} factRows=${countFact431('P431 非 lesson 的条')}`,
      )
      check(
        'P431d keywords 已满 24 个时拒绝，不静默丢标签',
        cap431.includes('上限 24') && count431('P431 关键词满的课') === 0,
        `receipt=${cap431.slice(0, 80)} rows=${count431('P431 关键词满的课')}`,
      )
      check(
        'P431d2 keywords 不是数组时也拒绝，不写一条没标签的记忆',
        badKw431.includes('keywords 数组') && count431('P431 keywords 不是数组') === 0,
        `receipt=${badKw431.slice(0, 80)} rows=${count431('P431 keywords 不是数组')}`,
      )

      const w431 = []
      const flakyTexts431 = [
        'P431 锁的坑之一：台风天出门前要把阳台花盆搬回屋。',
        'P431 锁的坑之二：给旧服务器换硬盘必须两个人先核对编号。',
        'P431 锁的坑之三：煮海带汤之前记得先把干海带泡发三小时。',
      ]
      for (let i = 1; i <= 3; i += 1) {
        w431.push(
          text431(
            await eng431.call(
              'memory_remember',
              {
                content: flakyTexts431[i - 1],
                level: 'lesson', project: 'P431', importance: 2,
                keywords: ['P431', '锁'],
                pattern_key: i === 2 ? ' Flaky-Lock ' : 'flaky-lock',
              },
              ex(i === 2 ? 's2' : 's1'),
            ),
          ),
        )
      }
      const stored431 = db431
        ? db431.prepare("SELECT keywords FROM lesson WHERE content LIKE 'P431 锁的坑%' ORDER BY rowid").all()
        : []
      const allTagged431 = stored431.length === 3 && stored431.every((r) => String(r.keywords).includes('pattern:flaky-lock'))
      check(
        'P431e pattern:key 真写进 keywords，前两条报进度、第三条跨 2 会话报规则候选',
        allTagged431 &&
          w431[0].includes('pattern:flaky-lock') &&
          w431[0].includes('当前 1 条 lesson（跨 1 个会话）') &&
          w431[1].includes('当前 2 条 lesson（跨 2 个会话）') &&
          !w431[1].includes('晋升 rules') &&
          w431[2].includes('当前 3 条 lesson（跨 2 个会话）') &&
          w431[2].includes('晋升 rules'),
        `tagged=${allTagged431}/${stored431.length} r3=${w431[2].split('\n').filter((l) => l.includes('pattern:')).join(' | ').slice(0, 140)}`,
      )

      const s431 = []
      const singleTexts431 = [
        'P431 同会话甲：自行车链条生锈了要先上油再骑。',
        'P431 同会话乙：夏天阳台的多肉植物不要天天浇水。',
        'P431 同会话丙：打印机卡纸时先关机再慢慢抽出纸张。',
      ]
      for (let i = 1; i <= 3; i += 1) {
        s431.push(
          text431(
            await eng431.call(
              'memory_remember',
              {
                content: singleTexts431[i - 1],
                level: 'lesson', project: 'P431', importance: 2,
                keywords: ['P431', '同会话'],
                pattern_key: 'single-task',
              },
              ex('same-session'),
            ),
          ),
        )
      }
      check(
        'P431f 3 条都在同一会话：只报条数，不提名 rules 候选',
        s431[2].includes('当前 3 条 lesson（跨 1 个会话）') && !s431[2].includes('晋升 rules'),
        `r3=${s431[2].split('\n').filter((l) => l.includes('pattern:')).join(' | ').slice(0, 140)}`,
      )

      const outA431 = text431(await eng431.call('memory_audit', { scope: 'patterns' }, { cwd: p431Ws, agentId: 'p431-a' }))
      const fA431 = jsonOf(outA431)?.findings ?? []
      const hitLock431 = fA431.find((x) => x.code === 'lesson_pattern_candidate' && String(x.detail).includes('flaky-lock'))
      check(
        'P431g scope patterns 只列够阈值的模式候选，并带只读下一步',
        Boolean(hitLock431) &&
          fA431.every((x) => x.domain === 'patterns') &&
          !fA431.some((x) => String(x.detail).includes('single-task')) &&
          hitLock431?.suggestedTool === 'memory_read' &&
          /只提名，没改层级/.test(String(hitLock431?.detail)) &&
          /不会自动消项/.test(String(hitLock431?.verifyBy)),
        JSON.stringify(fA431.map((x) => `${x.code}:${String(x.detail).slice(0, 50)}`)),
      )

      const hidden431 = []
      const hiddenTexts431 = [
        'P431 隐藏甲：雨后山路湿滑，下山一定要放慢脚步。',
        'P431 隐藏乙：去海边捡贝壳前先看一眼潮汐表。',
      ]
      for (let i = 1; i <= 2; i += 1) {
        hidden431.push(
          await eng431.call(
            'memory_remember',
            {
              content: hiddenTexts431[i - 1],
              level: 'lesson', project: 'P431', importance: 2,
              keywords: ['P431', '隐藏'],
              pattern_key: 'hidden-pace',
            },
            ex(`hs${i}`, 'p431-a'),
          ),
        )
      }
      const priv431 = text431(
        await eng431.call(
          'memory_remember',
          {
            content: 'P431 隐藏丙：深夜里给小猫添水时动作要轻一点。',
            level: 'lesson', project: 'P431', importance: 2,
            keywords: ['P431', '隐藏'],
            pattern_key: 'hidden-pace',
            scope: 'private',
          },
          ex('hs3', 'p431-b'),
        ),
      )
      const privId431 = (/id=([0-9a-z-]+)/i.exec(priv431) ?? [])[1] ?? ''
      const outAPriv431 = text431(await eng431.call('memory_audit', { scope: 'patterns' }, { cwd: p431Ws, agentId: 'p431-a' }))
      const outBPriv431 = text431(await eng431.call('memory_audit', { scope: 'patterns' }, { cwd: p431Ws, agentId: 'p431-b' }))
      const fB431 = jsonOf(outBPriv431)?.findings ?? []
      const hitHidden431 = fB431.find((x) => x.code === 'lesson_pattern_candidate' && String(x.detail).includes('hidden-pace'))
      check(
        'P431h 别人的 private lesson 不计数、不提名、不泄漏 id',
        privId431 !== '' &&
          !outAPriv431.includes(privId431) &&
          !outAPriv431.includes('hidden-pace') &&
          !outAPriv431.includes('跨 3 个会话'),
        `privId=${privId431.length} aHas=${outAPriv431.includes('hidden-pace')}/${outAPriv431.includes(privId431)}`,
      )
      check(
        'P431i 阳性对照：拥有 private 行的 agent 能看到 3 条跨 3 会话的候选',
        Boolean(hitHidden431) &&
          String(hitHidden431?.detail).includes('3 条 lesson') &&
          String(hitHidden431?.detail).includes('跨 3 个会话') &&
          String(hitHidden431?.evidence).includes(privId431),
        `hit=${String(hitHidden431?.detail ?? '').slice(0, 80)} ev=${String(hitHidden431?.evidence ?? '').slice(0, 80)}`,
      )
    } finally {
      try {
        await eng431.close?.()
      } catch {
        /* 句柄留着也无所谓，临时目录交给系统清 */
      }
    }
  } catch (e) {
    check('P431 夹具启动', false, String(e?.message ?? e))
  } finally {
    if (p431PrevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = p431PrevHome
  }
}

console.log(`\n${pass} pass / ${fail} fail`)
if (fail > 0) process.exitCode = 1
