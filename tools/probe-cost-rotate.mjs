/**
 * 成本账本轮转：只追加不轮转的账会越长越大（真机 9,280 行 / 1 MB），
 * 面板每次整文件读进来解析。这里验：
 *   R1 超过 2 MB 时切一代（cost.jsonl → cost.jsonl.1），新账从空文件重新开始
 *   R2 轮转后 readCost 把两代一起算（不是把旧账丢了）
 *   R3 没超线时不动账本（不白切）
 *   R4 面板正文交代轮转这件事（读者知道更早的账去哪儿了）
 *
 * 用法：node tools/probe-cost-rotate.mjs
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'macro-cost-rotate-'))
process.env.DSH_HOME = join(tmp, 'dsh-home')
process.env.MACRO_MEMORY_HOME = join(tmp, 'macro-home')
mkdirSync(process.env.MACRO_MEMORY_HOME, { recursive: true })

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

const cost = await import(pathToFileURL(join(root, 'lib/macro/cost.js')).href)
const file = cost.ledgerPath()
const archive = `${file}.1`
mkdirSync(join(file, '..'), { recursive: true })

// ── R3 先验「没超线不动」：一条小账，不应产生 .1 ─────────────────────────
cost.recordCall({ tool: 'small', ok: true, argsChars: 1, resultChars: 1, ms: 1 })
check('R3 没超线时不轮转（不白切一份账）', !existsSync(archive), existsSync(archive) ? '出现了 .1' : '无 .1')

// ── R1 造一份 2.2 MB 的旧账，再记一笔 → 应该切成 .1 ───────────────────────
const pad = 'x'.repeat(2_200_000)
const bigLine = JSON.stringify({ tool: 'big', ok: true, argsChars: 0, resultChars: pad.length, ms: 2, pad })
writeFileSync(file, `${bigLine}\n`, 'utf8')
const beforeSize = statSync(file).size
cost.recordCall({ tool: 'after-rotate', ok: true, argsChars: 3, resultChars: 4, ms: 5 })
check('R1 超过 2 MB 时把旧账切成 cost.jsonl.1', existsSync(archive) && statSync(archive).size === beforeSize, `旧账 ${beforeSize} B`)
const curLines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
check('R1 新账从空文件重新开始（只有刚记的这一条）', curLines.length === 1 && JSON.parse(curLines[0]).tool === 'after-rotate', `${curLines.length} 行`)

// ── R2 面板把两代一起算 ─────────────────────────────────────────────────
const report = cost.readCost(10)
const tools = report.stats.byTool.map((b) => b.name)
check('R2 readCost 把轮转前的账也算进来（两代都在）', tools.includes('big') && tools.includes('after-rotate') && report.stats.calls === 2,
  `calls=${report.stats.calls} tools=${tools.join(',')}`)
check('R2 口径说明仍按两代的真行数算（不是只算当前文件）', /统计最近 2 次调用/.test(report.scope), report.scope)

// ── R4 面板正文交代轮转 ──────────────────────────────────────────────────
check('R4 面板正文说明更早的账在 cost.jsonl.1，且说清两代一起算', report.body.includes('cost.jsonl.1') && report.body.includes('两代一起算'),
  report.body.split('\n').filter((l) => l.includes('更早的账')).join(' / ').slice(0, 120))

// ── R5 读不出来 vs 没记过账：.1 不存在时也要说实话 ─────────────────────
// 收口 P29 时 fusion AL3 抓到过一次：两代「读不出来」用 && 合并，缺一份 .1 就把
// EISDIR 降级成「还没记过账」。这里把账本位置做成目录（读是 EISDIR），.1 故意不存在。
rmSync(archive, { force: true })
rmSync(file, { force: true })
mkdirSync(file)
{
  const broken = cost.readCost(10)
  check('R5 一代读不出来就算读不出来（不被另一代的「不存在」抹掉）',
    broken.body.includes('这次读不出来') && broken.body.includes('不是账本是空的') && !broken.body.includes('还没记过账'),
    broken.body.split('\n')[0].slice(0, 90))
}

console.log('---')
console.log(fail === 0 ? `ALL PASS（${pass} 条）` : `${pass} 通过 / ${fail} 失败`)
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }) } catch {}
process.exit(fail === 0 ? 0 : 1)
