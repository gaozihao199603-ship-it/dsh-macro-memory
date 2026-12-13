import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const Meow = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)
const { settleReflect, writeReflectPending, readReflectPending } = Meow

let pass = 0
let fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) { pass += 1; console.log(`PASS  ${name}${extra ? `  ${extra}` : ''}`) }
  else { fail += 1; console.log(`FAIL  ${name}${extra ? `  ${extra}` : ''}`) }
}

const box = mkdtempSync(join(tmpdir(), 'p153-'))
const ws = join(box, 'ws')
const dir = '.dsh-meow'
mkdirSync(join(ws, dir), { recursive: true })
const ledgerFile = join(ws, dir, 'incident-ledger.jsonl')
const ledgerRows = () => {
  if (!existsSync(ledgerFile)) return []
  return readFileSync(ledgerFile, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
}

// B10a 卡上要带 session / turn / plan
writeReflectPending(ws, dir, { kinds: ['tool-error', 'repeat'], worstTool: 'bash' }, 'sess-A', 3)
const card = readReflectPending(ws, dir)
ok(card?.session === 'sess-A' && card?.turn === 3, 'B10a 待验卡记住是哪个窗口、第几轮', JSON.stringify({ session: card?.session, turn: card?.turn }))
ok(Array.isArray(card?.plan) && card.plan.includes('tool-error'), 'B10a2 待验卡记住要验哪些项', JSON.stringify(card?.plan))

// B10b 别的窗口不替它结账
const foreign = settleReflect(ws, dir, { session: 'sess-B', turn: 9, writes: 5, writesOk: 5, writesFailed: 0 })
ok(foreign?.foreign === true, 'B10b 别的窗口的卡不替它结账', JSON.stringify(foreign))
ok(readReflectPending(ws, dir)?.session === 'sess-A', 'B10b2 卡还在，等它的主人来结')

// B10c 同一个窗口但写入全失败 → 不能算「跟进了」
const bad = settleReflect(ws, dir, { session: 'sess-A', turn: 4, writes: 2, writesOk: 0, writesFailed: 2 })
ok(bad?.ok === false && bad?.why === 'writes-failed', 'B10c 两次记忆调用都失败，判成写失败', JSON.stringify(bad))
const rows1 = ledgerRows()
const last1 = rows1[rows1.length - 1]
ok(last1?.kinds?.includes('no-followup') && last1?.why === 'writes-failed', 'B10c2 账本记的是「写失败」而不是含糊一句', JSON.stringify(last1))
ok(readReflectPending(ws, dir) === void 0, 'B10c3 结完账卡就撤掉')

// B10d 真写进去 → 成功，不再记账
const n0 = ledgerRows().length
writeReflectPending(ws, dir, { kinds: ['tool-error'], worstTool: 'bash' }, 'sess-A', 5)
const good = settleReflect(ws, dir, { session: 'sess-A', turn: 6, writes: 1, writesOk: 1, writesFailed: 0 })
ok(good?.ok === true, 'B10d 写成功了就判成功', JSON.stringify(good))
ok(ledgerRows().length === n0, 'B10d2 成功不记 no-followup')

// B10e 过期的卡说「过期」，不冒充「无需写」
writeReflectPending(ws, dir, { kinds: ['turn-error'], worstTool: 'x' }, 'sess-A', 7, Date.now() - 25 * 60 * 60 * 1000)
const old = settleReflect(ws, dir, { session: 'sess-A', turn: 8, writes: 0, writesOk: 0, writesFailed: 0 })
ok(old?.expired === true && old?.ok === void 0, 'B10e 超过 24 小时的卡判过期', JSON.stringify(old))
ok(ledgerRows().length === n0, 'B10e2 过期不记 no-followup（没结论就不栽赃）')

// B10f 老版本写的卡（没有 session）仍能被本窗口结账
writeFileSync(join(ws, dir, 'reflect-pending.json'), JSON.stringify({ t: Date.now(), kinds: ['old'], tool: 'bash' }))
const legacy = settleReflect(ws, dir, { session: 'sess-A', turn: 9, writes: 1, writesOk: 1, writesFailed: 0 })
ok(legacy?.ok === true, 'B10f 老卡没有 session 也能结账', JSON.stringify(legacy))

// B10g 一个字没写 ≠ 写失败
writeReflectPending(ws, dir, { kinds: ['turn-error'] }, 'sess-A', 10)
const none = settleReflect(ws, dir, { session: 'sess-A', turn: 11, writes: 0, writesOk: 0, writesFailed: 0 })
ok(none?.ok === false && none?.why === 'no-write', 'B10g 一次都没调用判成没写', JSON.stringify(none))

// [issue #2 B10] 反思轮自己回「无需记忆」= 有结论地不写，不是「没跟进」
const n2 = ledgerRows().length
writeReflectPending(ws, dir, { kinds: ['tool-error'] }, 'sess-A', 12)
const na = settleReflect(ws, dir, { session: 'sess-A', turn: 13, writes: 0, writesOk: 0, writesFailed: 0, noNeed: true })
ok(na?.ok === true && na?.na === true && na?.why === 'no-need', 'B10h 反思轮明确说「无需记忆」判有结论，不算没跟进', JSON.stringify(na))
ok(ledgerRows().length === n2, 'B10h2 无需记忆不记 no-followup')

// 部分成功：写进去一条、也失败一条——算跟进过，但要把失败那半说清
writeReflectPending(ws, dir, { kinds: ['tool-error'] }, 'sess-A', 14)
const part = settleReflect(ws, dir, { session: 'sess-A', turn: 15, writes: 2, writesOk: 1, writesFailed: 1 })
ok(part?.ok === true && part?.partial === true, 'B10i 一成一败算部分成功，不冒充全成功', JSON.stringify(part))
ok(ledgerRows().length === n2, 'B10i2 部分成功也不记 no-followup')

// 无需记忆只在「一条都没写成」时成立：真写进去了就不该拿它当挡箭牌
writeReflectPending(ws, dir, { kinds: ['tool-error'] }, 'sess-A', 16)
const naOver = settleReflect(ws, dir, { session: 'sess-A', turn: 17, writes: 1, writesOk: 1, writesFailed: 0, noNeed: true })
ok(naOver?.ok === true && naOver?.na === void 0 && naOver?.partial === false, 'B10j 真写了就不按「无需记忆」算', JSON.stringify(naOver))

try { rmSync(box, { recursive: true, force: true }) } catch {}
console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
