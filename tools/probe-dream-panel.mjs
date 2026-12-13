import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Meow from '../vendor/meow-memory/lib/index.js'
import { readDreamPanel } from '../lib/macro/dreamledger.js'

let pass = 0
let fail = 0
const ok = (name, cond, detail = '') => {
  if (cond) { pass += 1; console.log(`PASS ${name}${detail === '' ? '' : ` · ${detail}`}`) }
  else { fail += 1; console.log(`FAIL ${name}${detail === '' ? '' : ` · ${detail}`}`) }
}

const ws = mkdtempSync(join(tmpdir(), 'probe-dream-panel-'))
const db = Meow.getDb(ws, '.dsh-meow')
for (const [runAt, summary] of [[1_790_000_000_000, '第一轮整理'], [1_790_000_100_000, '第二轮整理'], [1_790_000_200_000, '第三轮整理']]) {
  db.db.prepare("INSERT INTO dream_log (run_at, summary, changes, note) VALUES (?, ?, ?, '')").run(runAt, summary, JSON.stringify({ plan: { projects: ['p1'] } }))
}

const panel = (opts = {}) => readDreamPanel({ workspace: ws, dir: '.dsh-meow', ...opts })
const scopeOf = (opts) => String(panel(opts).scope || '')

const big = scopeOf({ limit: 200 })
ok('D1 limit 超过 50 要说清被夹到 50', big.includes('一次最多列 50 条') && big.includes('这次按 50 条列'), JSON.stringify(big.slice(0, 80)))
ok('D1b 「你要的是」写用户给的那个数，不写夹完的数', big.includes('你要的是 200 条') && !big.includes('你要的是 50 条'), JSON.stringify(big.slice(0, 120)))

const word = scopeOf({ limit: 'abc' })
ok('D2 limit 不是数字要说清按默认 5 条', word.includes('不是数字') && word.includes('按默认 5 条'), JSON.stringify(word.slice(0, 80)))

const neg = scopeOf({ limit: -3 })
ok('D3 limit 负数要说清没有「从后往前数」', neg.includes('是负数') && neg.includes('从后往前数'), JSON.stringify(neg.slice(0, 80)))

const frac = scopeOf({ limit: 2.9 })
ok('D4 limit 小数要说清按 2 条算', frac.includes('条数只能是整数') && frac.includes('按 2 条算'), JSON.stringify(frac.slice(0, 80)))

const pWord = scopeOf({ page: 'x' })
ok('D5 page 不是数字要说清按第 1 页', pWord.includes('page 给的是') && pWord.includes('第 1 页'), JSON.stringify(pWord.slice(0, 80)))

const pZero = scopeOf({ page: 0 })
ok('D6 page=0 要说清页码从 1 起', pZero.includes('页码从 1 起') && pZero.includes('第 1 页'), JSON.stringify(pZero.slice(0, 80)))

const clean = scopeOf({ limit: 2, page: 1 })
ok('D7 合法 limit / page 不许多话', !clean.includes('最多列 50 条') && !clean.includes('不是数字') && !clean.includes('是负数') && !clean.includes('只能是整数') && clean.includes('列最近 2 次整理记录'), JSON.stringify(clean.slice(0, 100)))

console.log(fail === 0 ? 'ALL PASS' : `FAILURES: ${fail}`)
try { rmSync(ws, { recursive: true, force: true }) } catch {}
process.exit(fail === 0 ? 0 : 1)
