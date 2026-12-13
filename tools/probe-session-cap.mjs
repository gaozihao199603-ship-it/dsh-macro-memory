// [0.65.0-dev · P73] 判据：会话账本里的 searched / accessed 只增不减。
//
// 0.6.49 已经为 injected 修过一次同样的事（index.js 8373-8379：永久拉黑 → 45 问里
// 5 轮整轮空、2 轮只给 1 条），但那次的窗口只作用在 injected 上；searched / accessed
// 至今没有上限，而 readSeen() 把三者并成一个集合，检索时拿它排除候选。长会话里
// （主人明确不爱开新会话），翻过的条目越攒越多，最后「问什么都是看过的」，检索静默变空。
// 这里钉三件事：
//   T1 写盘时把 searched 截到最近 SEEN_SEARCHED_CAP 条（最老的先走）
//   T2 被截掉的条目回到候选（readSeen 不再含它）
//   T3 没被截掉的仍然被排除（不是把整个账本清空）
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'p73-dsh-'))
const Meow = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)
const ENGINE = readFileSync(join(root, 'vendor', 'meow-memory', 'lib', 'index.js'), 'utf8')

let pass = 0
let fail = 0
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1
    console.log(`PASS ${name}${detail === '' ? '' : `  ${detail}`}`)
  } else {
    fail += 1
    console.log(`FAIL ${name}${detail === '' ? '' : `  ${detail}`}`)
  }
}

const SID = 'sess-p73-cap'
const DIR = '.dsh-meow'
const OLD = 'p73old01-1111111111111111111111111111'
const KEEP = 'p73new01-2222222222222222222222222222'
const CAP = 600

const ws = mkdtempSync(join(tmpdir(), 'p73-ws-'))
mkdirSync(join(ws, DIR, 'sessions'), { recursive: true })

try {
  const db = Meow.getDb(ws, DIR)
  const now = Date.now()
  db.insert({ id: OLD, level: 'fact', title: 'P73 老的一条', content: 'P73 老条目正文：被翻过之后就再也没出现过。', importance: 3, project: 'p73', keywords: ['P73', '老条目'], status: 'active', created_at: now, updated_at: now })
  db.insert({ id: KEEP, level: 'fact', title: 'P73 新的一条', content: 'P73 新条目正文：最近刚翻过，这一轮不该重复。', importance: 3, project: 'p73', keywords: ['P73', '新条目'], status: 'active', created_at: now, updated_at: now })

  // 造一份「长会话」的账本：最老的是 OLD，最新的 2998 条填充，最后是 KEEP。
  const filler = Array.from({ length: 2998 }, (_, i) => `p73fill${String(i).padStart(2, '0')}-3333333333333333333333333333`)
  const seeded = [OLD, ...filler, KEEP]
  writeFileSync(
    join(ws, DIR, 'sessions', `${SID}.json`),
    JSON.stringify({ injected: [], searched: seeded, accessed: [], written: [], projectsQueried: [], reinjectPending: false, currentProject: null, injectChars: 0, lastQueryTerms: [], lastTopScore: 0, injectRound: 0, injectSeenAt: {} }),
    'utf8',
  )

  // 任何一次记账都会把整份账本重写一遍——截断应该发生在写盘这一刻。
  Meow.markSearched(ws, SID, ['p73fresh-444444444444444444444444444'], DIR)

  const raw = JSON.parse(readFileSync(join(ws, DIR, 'sessions', `${SID}.json`), 'utf8'))
  check('T1 写盘时把 searched 截到上限', raw.searched.length <= CAP, `searched=${raw.searched.length} cap=${CAP}`)
  check('T1b 留下的是最近的（KEEP 还在）', raw.searched.includes(KEEP), `tail=${raw.searched[raw.searched.length - 1]}`)
  check('T1c 最老的被请出账本（OLD 不在）', !raw.searched.includes(OLD), `head=${raw.searched[0]}`)

  const seen = Meow.readSeen(ws, SID, DIR)
  check('T2 被截掉的条目回到候选', !seen.has(OLD), `hasOld=${seen.has(OLD)}`)
  check('T3 没被截掉的仍然不重复给', seen.has(KEEP), `hasKeep=${seen.has(KEEP)}`)
  check('T3b 新记的那条也在排除集里', seen.has('p73fresh-444444444444444444444444444'), '')

  // 源码形状：截断真的写在 writeSeenFile 里，而不是某个调用点偶然做了一次。
  const at = ENGINE.indexOf('function writeSeenFile(')
  const body = ENGINE.slice(at, at + 1200)
  check('T4 截断在 writeSeenFile 里', at > 0 && /SEEN_SEARCHED_CAP/.test(body) && /slice\(-SEEN_SEARCHED_CAP\)/.test(body), `at=${at}`)
} finally {
  try { rmSync(ws, { recursive: true, force: true }) } catch {}
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail > 0) process.exitCode = 1
