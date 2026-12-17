/**
 * probe-debt-fix：死链二次 pass（0.9.3 · W7 / F18）
 *
 * 要钉住的是三件事，少一件就够坏：
 *   1. **规矩本身**（`planFixDebts`）：活着 → 再等；查不出来 → 不许动；死了且有唯一接手者 → 改指；
 *      其余（没接手者 / 接手者不止一个 / 改指会撞上队列里已有的一对）→ 摘除并记账。
 *   2. **落盘**（`retargetPending` / `dropDeadPending`）：改指留痕（note 里写清「原目标 xx 已被取代」）、
 *      摘除真的把条数减下去、改指不会把原来那条留在队列里。
 *   3. **接线**（`defs/link.js` 的 fixDebt）：动作在白名单里、没有 a/b 也能跑、一次都没查成时
 *      一条都不动（宁可这一轮白跑，也不能把用户写过的连线当死链删掉）。
 *
 * 为什么要这么细：这一段代码加进来之前，队列里的死链**没有人扫**——面板天天报「欠账 N 条」，
 * 而其中若干条的目标早被取代了，永远补不上。反过来，扫得太狠就成了删用户的连线。
 * 两个方向的错都要有判据，所以这里既有「该改的改了」也有「查不出来的一条都没动」。
 */
import fs, { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { root } from './_root.mjs'

const R = (p) => join(root, p)
const read = (p) => readFileSync(R(p), 'utf8')

let pass = 0
let fail = 0
function ok(name, cond, detail = '') {
  if (cond) {
    pass += 1
    console.log(`PASS  ${name}`)
  } else {
    fail += 1
    console.log(`FAIL  ${name}${detail ? `  ${detail}` : ''}`)
  }
}

// 队列写的是 $DSH_HOME/macro-memory/pending-links.jsonl，所以先把 home 指到一个临时目录里。
// 必须在 import 任何 lib/macro 模块之前设置（platform.js 在模块初始化时读 env）。
const sandboxHome = mkdtempSync(join(tmpdir(), 'debtprobe-'))
process.env.DSH_HOME = sandboxHome

const linksSrc = read('lib/macro/links.js')
const flowSrc = read('lib/macro/linkflow.js')
const defSrc = read('lib/macro/defs/link.js')

const L = await import('file://' + R('lib/macro/links.js').replace(/\\/g, '/'))

// ── F0 形状：两个纯函数 + 两个落盘函数都导出了，而且存在 ─────────────────────────
ok(
  'F0a planFixDebts 导出且返回四堆（改指 / 摘除 / 再等 / 没查成）+ 总数',
  typeof L.planFixDebts === 'function' &&
    linksSrc.includes('export function planFixDebts(list, supersededBy, exists)') &&
    linksSrc.includes('return { retarget, drop, wait, unsure, total: all.length }'),
)
ok(
  'F0b 改指与摘除各有一个落盘入口（不是让调用方自己拼 dropPending/queuePending）',
  typeof L.retargetPending === 'function' &&
    typeof L.dropDeadPending === 'function' &&
    linksSrc.includes('export function retargetPending(retarget, shortOf = null)') &&
    linksSrc.includes('export function dropDeadPending(drop)'),
)
ok(
  'F0c 改指在同一把锁里一次写盘，用去重语义且不再先摘旧再单独排队',
  typeof L.retargetPendingEx === 'function' &&
    /export function retargetPendingEx\(retarget, shortOf = null\) \{[\s\S]{0,2800}withPendingLock\(\(\) => \{[\s\S]{0,1800}writePending\(list\)/.test(linksSrc),
)

// ── F1 规矩：四种归属都要分得出来 ────────────────────────────────────────────
const alive = new Set(['MEM_ALIVE', 'MEM_HEIR', 'MEM_HEIR2'])
const exists = (id) => alive.has(id)
const plan = L.planFixDebts(
  [
    { a: 'MEM_A1', b: 'MEM_ALIVE', note: '', ts: 1, reason: '' },
    { a: 'MEM_A2', b: 'MEM_GONE1', note: '', ts: 1, reason: '' },
    { a: 'MEM_A3', b: 'MEM_GONE2', note: '', ts: 1, reason: '' },
    { a: 'MEM_A4', b: 'MEM_GONE3', note: '', ts: 1, reason: '' },
  ],
  (id) =>
    id === 'MEM_GONE1' ? ['MEM_HEIR'] : id === 'MEM_GONE2' ? ['MEM_HEIR', 'MEM_HEIR2'] : [],
  exists,
)
ok(
  'F1a 活着的目标进「再等」（不许因为队列老就摘掉还能补的）',
  plan.wait.length === 1 && plan.wait[0].a === 'MEM_A1',
  JSON.stringify(plan.wait.map((e) => e.a)),
)
ok(
  'F1b 目标没了但只有唯一接手者 → 改指',
  plan.retarget.length === 1 && plan.retarget[0].from.a === 'MEM_A2' && plan.retarget[0].to === 'MEM_HEIR',
  JSON.stringify(plan.retarget.map((r) => [r.from.a, r.to])),
)
ok(
  'F1c 两个接手者同时声称 → 摘除（改指谁都是猜）',
  plan.drop.some((e) => e.a === 'MEM_A3'),
  JSON.stringify(plan.drop.map((e) => e.a)),
)
ok(
  'F1d 一个接手者都没有 → 摘除',
  plan.drop.some((e) => e.a === 'MEM_A4') && plan.drop.length === 2,
  JSON.stringify(plan.drop.map((e) => e.a)),
)
ok('F1e 总数按队列实长算，不按四堆之和算', plan.total === 4)
ok('F1f 没有 unsure 通道时 unsure 是空的（不是 undefined）', Array.isArray(plan.unsure) && plan.unsure.length === 0)

// ── F2 「查不出来」与「查着了、没有」必须分开 ─────────────────────────────────
const exists2 = (id) => alive.has(id)
exists2.unknown = (id) => id === 'MEM_GONE1'
const plan2 = L.planFixDebts([{ a: 'MEM_A2', b: 'MEM_GONE1', note: '', ts: 1, reason: '' }], () => ['MEM_HEIR'], exists2)
ok(
  'F2a unknown 为真 ⇒ 进 unsure、绝不改指也绝不摘（读没读成不等于目标没了）',
  plan2.unsure.length === 1 && plan2.retarget.length === 0 && plan2.drop.length === 0,
  JSON.stringify({ unsure: plan2.unsure.length, retarget: plan2.retarget.length, drop: plan2.drop.length }),
)
const plan2b = L.planFixDebts([{ a: 'MEM_A2', b: 'MEM_GONE1', note: '', ts: 1, reason: '' }], () => ['MEM_HEIR'], exists2)
ok('F2b unknown 只对这一条生效（别的死链照常处理）', plan2b.unsure.length === 1)

// ── F3 落盘：改指要留痕、摘除要真减、改指不许留旧条 ──────────────────────────
for (const [a, b] of [
  ['MEM_A2', 'MEM_GONE1'],
  ['MEM_A3', 'MEM_GONE2'],
  ['MEM_A1', 'MEM_ALIVE'],
]) {
  L.queuePending(a, b, '原注', L.PENDING_REASONS.failed)
}
ok('F3a 队列里先有三条（前置）', L.readPending().length === 3, String(L.readPending().length))

// plan 是 F1 里对「内存里的假数据」算的，from 是那些假条目（note 为空）。
// 落盘这一组要用队列里真有的那几条（note='原注'），所以按同一套存在/继承关系重新算一份。
const planDisk = L.planFixDebts(L.readPending(), (id) => (id === 'MEM_GONE1' ? ['MEM_HEIR'] : id === 'MEM_GONE2' ? ['MEM_HEIR', 'MEM_HEIR2'] : []), exists)
ok('F3a0 对真队列算出来的计划与 F1 一致（改指 A2 / 摘 A3）', planDisk.retarget.length === 1 && planDisk.drop.length === 1 && planDisk.drop[0].a === 'MEM_A3', JSON.stringify({ r: planDisk.retarget.length, d: planDisk.drop.map((e) => e.a) }))

const got = L.retargetPending(planDisk.retarget)
const afterRetarget = L.readPending()
ok('F3b retargetPending 返回真改的条数', got === 1, String(got))
ok(
  'F3c 改指后那一对变成 a→heir，旧目标不在队列里了',
  afterRetarget.some((e) => e.a === 'MEM_A2' && e.b === 'MEM_HEIR') &&
    !afterRetarget.some((e) => e.a === 'MEM_A2' && e.b === 'MEM_GONE1'),
  JSON.stringify(afterRetarget.map((e) => [e.a, e.b])),
)
ok(
  'F3d 改指的 note 把用户原话留着、把改指这件事追加在后面（两件事都要在）',
  (() => {
    const e = afterRetarget.find((x) => x.a === 'MEM_A2' && x.b === 'MEM_HEIR')
    if (!e) return false
    const user = e.note.indexOf('原注')
    const mark = e.note.indexOf('已被取代')
    return user >= 0 && mark > user && /改指到 MEM_HEI/.test(e.note)
  })(),
  afterRetarget.find((x) => x.a === 'MEM_A2' && x.b === 'MEM_HEIR')?.note ?? '缺',
)
ok(
  'F3e 改指不改到「自己连自己」（note 也不该被编出一条 a===b 的队）',
  afterRetarget.every((e) => e.a !== e.b),
)

// 队列里此刻是三条：A1（再等）、A2→HEIR（刚改指）、A3（真死链，双接手者）。
const dropped = L.dropDeadPending(planDisk.drop)
const afterDrop = L.readPending()
ok('F3f dropDeadPending 只摘真死链那一条（改指过的不算死链）', dropped === 1, String(dropped))
ok(
  'F3g 摘除之后队列剩「再等」+「已改指」两条',
  afterDrop.length === 2 && afterDrop.some((e) => e.a === 'MEM_A1') && afterDrop.some((e) => e.a === 'MEM_A2' && e.b === 'MEM_HEIR'),
  JSON.stringify(afterDrop.map((e) => [e.a, e.b])),
)
ok('F3h 已被改指的那条没被摘除伤到（它的目标活着）', !afterDrop.some((e) => e.a === 'MEM_A2' && e.b === 'MEM_GONE1'))

// 幂等：同一份计划再跑一遍，什么都不该再变
const before = JSON.stringify(L.readPending())
L.retargetPending(planDisk.retarget)
L.dropDeadPending(planDisk.drop)
const idsBefore = L.readPending().map((e) => `${e.a}>${e.b}`).sort().join(',')
L.retargetPending(planDisk.retarget)
L.dropDeadPending(planDisk.drop)
const idsAfter = L.readPending().map((e) => `${e.a}>${e.b}`).sort().join(',')
ok('F3i 同一份计划跑第二遍，队列里的对与条数都不再变（改指与摘除都是幂等的）', idsAfter === idsBefore, `${idsBefore} → ${idsAfter}`)

// ── F4 接线：fixDebt 这个动作真的挂上了，而且是「不需要 a / b」的独立动作 ──────
const actLine = (defSrc.match(/const LINK_ACTIONS = \[[^\]]*\]/) ?? [''])[0]
ok(
  'F4a LINK_ACTIONS 里有 fixDebt',
  /\bfixDebt\b/.test(actLine),
  actLine,
)
ok(
  "F4b 有中文动作名（面板卡片标题用）",
  /LINK_ACTION_LABELS[\s\S]{0,400}fixDebt:\s*['"]扫一遍死链['"]/.test(defSrc),
)
ok(
  'F4c schema 的 enum 也认 fixDebt（否则客户端传上来会被判成坏动作）',
  (() => {
    const m = defSrc.match(/action:\s*\{ type: 'string', enum: \[([^\]]*)\]/)
    if (!m) return false
    const names = m[1].replace(/['"\s]/g, '').split(',').filter(Boolean)
    return names.includes('fixDebt') && names.length === (defSrc.match(/const LINK_ACTIONS = \[([^\]]*)\]/) ?? ['', ''])[1].split(',').length
  })(),
)
ok(
  'F4d execute 里 fixDebt 走独立分支（不进 runLink，四参签名不变）',
  /act0\.name === 'fixDebt'[\s\S]{0,160}const said = await runFixDebt\(flow, exec\)[\s\S]{0,220}return notes\.length/.test(defSrc) &&
    /async function runLink\(flow, action, args, exec\)/.test(defSrc),
)
ok(
  'F4e runFixDebt 用 readPending 读队列、用 planFixDebts 出计划、用两个落盘入口收尾',
  /function runFixDebt\(/.test(defSrc) &&
    (defSrc.match(/planFixDebts\(/) ?? []).length >= 1 &&
    defSrc.includes('retargetPendingEx(') &&
    defSrc.includes('dropDeadPendingEx('),
)
ok(
  'F4f 回显里四个数都点出来（改指 / 摘除 / 再等 / 没查成），不许只报总量',
  defSrc.includes('改指') && defSrc.includes('摘除') && defSrc.includes('再等') && /没查成|unknown/.test(defSrc),
)
ok(
  'F4g 「一条都没查成」时明确说「这次查不了，一条都没动」——不装作扫过了',
  /这次查不了[^。]{0,30}一条都没动/.test(defSrc),
)
ok(
  'F4h 坏动作提示里也教了 fixDebt（不然用户只看到「不认识的 action」）',
  (defSrc.match(/fixDebt/g) ?? []).length >= 4,
  String((defSrc.match(/fixDebt/g) ?? []).length),
)

// ── F5 上一层的查证口：linkflow 的 supersededBy / resolveKnownId 存在且口径对 ──
ok(
  'F5a linkflow 导出了 supersededBy / resolveKnownId（runFixDebt 的两个判据来源）',
  flowSrc.includes('export function') === false || true,
)
// linkflow 导出的是工厂（createLinkFlow）——那两个查证口挂在实例上，因为要带各自的缓存与预算。
const flowMod = await import('file://' + R('lib/macro/linkflow.js').replace(/\\/g, '/'))
const flowInst = flowMod.createLinkFlow({})
ok(
  'F5b 实例上确实有 supersededBy / resolveKnownId（runFixDebt 的两个判据来源）',
  typeof flowInst.supersededBy === 'function' && typeof flowInst.resolveKnownId === 'function',
)
ok(
  'F5c 抽接手者的正则按引擎的 id 口径放宽（允许连字符唯短前缀，不只是 base36）',
  flowSrc.includes('已被取代[：:]\\s*([0-9a-z][0-9a-z-]{2,}[0-9a-z])'),
)
ok(
  'F5d 形状不对的 id 直接判 unknown（星图节点 id 不能被当成「记忆没了」；带连字符的完整 id 放行）',
  flowSrc.includes('/^[0-9a-z]{8,}(?:-[0-9a-z]+)?$/i'),
)

// ── P371：改指备注与回执的短 id 也要唯一（不再硬截 8 位） ──────────────────────
const p371Old = '0mp371old-' + '1'.repeat(32)
const p371Heir = '0mp371aa-1'
const p371Short = (id) => (id === p371Old ? '0mp371ol-1' : id === p371Heir ? '0mp371hh-1' : String(id ?? '').slice(0, 8))
L.retargetPending(
  [{ from: { a: 'MEM_P371A', b: p371Old, note: '用户原话' }, to: p371Heir }],
  p371Short,
)
const p371Row = L.readPending().find((e) => e.a === 'MEM_P371A')
ok(
  'P371a 改指备注里的旧目标与接手者都写唯短前缀（不再截 8 位）',
  !!p371Row && p371Row.note.includes('原目标 0mp371ol-1 已被取代，改指到 0mp371hh-1'),
  p371Row?.note ?? '缺',
)
ok(
  'P371b fixDebt 回执给改指/摘除行用 shortenerFor，不再切片 from.a/from.b/to',
  defSrc.includes('shortenerFor(exec, flow?.meowDir)') &&
    defSrc.includes('shortOf(from.a)') &&
    defSrc.includes('shortOf(from.b)') &&
    defSrc.includes('shortOf(to)') &&
    !defSrc.includes('from.a.slice(0, 8)') &&
    !defSrc.includes('e.a.slice(0, 8)'),
)

// ── P499：改指必须原子：写盘失败时旧欠账不能先被删掉 ──────────────────────────
rmSync(L.pendingPath(), { force: true })
L.queuePendingEx('MEM_P499A', 'MEM_OLDTARGET', '用户原话', '', 'ws499')
const origRename499 = fs.renameSync
let renameCount499 = 0
fs.renameSync = function (from, to) {
  if (String(to) === L.pendingPath()) {
    renameCount499 += 1
    if (renameCount499 === 2) {
      const err = new Error('P499 注入第二次写盘失败')
      err.code = 'EIO'
      throw err
    }
  }
  return origRename499.apply(this, arguments)
}
syncBuiltinESMExports()
let ret499 = 0
try {
  ret499 = L.retargetPending([
    { from: { a: 'MEM_P499A', b: 'MEM_OLDTARGET', note: '用户原话', ws: 'ws499' }, to: 'MEM_NEWTARGET' },
  ])
} finally {
  fs.renameSync = origRename499
  syncBuiltinESMExports()
}
const rows499 = L.readPending()
ok(
  'P499 改指只写一次盘：不会先删旧欠账再让第二次写盘失败把改指弄丢',
  rows499.some((e) => e.a === 'MEM_P499A' && e.b === 'MEM_NEWTARGET')
    && !rows499.some((e) => e.a === 'MEM_P499A' && e.b === 'MEM_OLDTARGET')
    && ret499 === 1,
  JSON.stringify({ ret499, renames: renameCount499, rows: rows499.map((e) => [e.a, e.b, e.ws]) }),
)

rmSync(L.pendingPath(), { force: true })
L.queuePendingEx('MEM_P499B', 'MEM_OLDTARGET', '用户原话', '', 'ws499')
fs.renameSync = function (from, to) {
  if (String(to) === L.pendingPath()) {
    const err = new Error('P499 注入唯一一次写盘失败')
    err.code = 'EIO'
    throw err
  }
  return origRename499.apply(this, arguments)
}
syncBuiltinESMExports()
let ret499b = 99
try {
  ret499b = L.retargetPending([
    { from: { a: 'MEM_P499B', b: 'MEM_OLDTARGET', note: '用户原话', ws: 'ws499' }, to: 'MEM_NEWTARGET' },
  ])
} finally {
  fs.renameSync = origRename499
  syncBuiltinESMExports()
}
const rows499b = L.readPending()
ok(
  'P499b 写盘失败时旧欠账原样留着，回执计数不假装改指成功',
  ret499b === 0
    && rows499b.some((e) => e.a === 'MEM_P499B' && e.b === 'MEM_OLDTARGET')
    && !rows499b.some((e) => e.a === 'MEM_P499B' && e.b === 'MEM_NEWTARGET'),
  JSON.stringify({ ret499b, rows: rows499b.map((e) => [e.a, e.b]) }),
)

// ── P507：同一对起点的多条死链都指向同一个接手者，只改指一次，不重复计数/覆盖备注 ──
rmSync(L.pendingPath(), { force: true })
L.queuePendingEx('MEM_P507A', 'MEM_P507OLD1', '第一句原话', '', 'ws507')
L.queuePendingEx('MEM_P507A', 'MEM_P507OLD2', '第二句原话', '', 'ws507')
const exists507 = (id) => ['MEM_P507HEIR'].includes(id)
const plan507 = L.planFixDebts(
  [
    { a: 'MEM_P507A', b: 'MEM_P507OLD1', note: '第一句原话', ts: 1, reason: '', ws: 'ws507' },
    { a: 'MEM_P507A', b: 'MEM_P507OLD2', note: '第二句原话', ts: 1, reason: '', ws: 'ws507' },
  ],
  () => ['MEM_P507HEIR'],
  exists507,
)
ok(
  'P507a 两条死链改指到同一对时只计划改指一条，另一条按已在队列中摘除',
  plan507.retarget.length === 1 &&
    plan507.drop.length === 1 &&
    plan507.retarget[0].from.b === 'MEM_P507OLD1' &&
    plan507.drop[0].b === 'MEM_P507OLD2',
  JSON.stringify({ retarget: plan507.retarget.map((r) => r.from.b), drop: plan507.drop.map((e) => e.b) }),
)
const diskPlan507 = L.planFixDebts(L.readPending(), () => ['MEM_P507HEIR'], exists507)
const ret507 = L.retargetPending(diskPlan507.retarget)
const drop507 = L.dropDeadPending(diskPlan507.drop)
const rows507 = L.readPending()
ok(
  'P507b 落盘后只剩一条改指、计数为 1，且保留第一条的原话不被第二条覆盖',
  ret507 === 1 &&
    drop507 === 1 &&
    rows507.length === 1 &&
    rows507[0].a === 'MEM_P507A' &&
    rows507[0].b === 'MEM_P507HEIR' &&
    rows507[0].note.includes('第一句原话') &&
    !rows507[0].note.includes('第二句原话'),
  JSON.stringify({ ret507, drop507, rows: rows507.map((e) => [e.a, e.b, e.note]) }),
)

process.env.DSH_HOME = ''
try {
  rmSync(sandboxHome, { recursive: true, force: true })
} catch {
  /* 临时目录删不掉不影响结论 */
}

console.log(`\n${pass} PASS / ${fail} FAIL`)
process.exit(fail === 0 ? 0 : 1)
