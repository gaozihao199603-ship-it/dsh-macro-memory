#!/usr/bin/env node
/**
 * 追加行的「半行」问题（P66）。
 *
 * 场景：进程在一行写到一半时被杀，文件末尾留下 `{"a":2`。下一次追加如果直接接上去，
 * 新写的那条会跟半行拼成一条坏行——账面上只多了一个「坏行」，实际是**新账丢了**。
 *
 * 判据：
 *   A1 store.appendJsonlDetail 追加后，新条能读到（entries 里有它）
 *   A2 半行仍在（读侧按坏行跳过，不伪造一条完整的）
 *   A3 文件本来以换行结尾时，不额外插空行
 *   A4 文件不存在 / 空文件时，开头不多一个换行
 *   A5 客户端离线队列 pending.jsonl 有半行时，新排的写仍能读回来
 *   A6 六个追加点都不再裸调 appendFileSync（统一走 core/jsonl.js）
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { root } from './_root.mjs'

const ROOT = root
const home = mkdtempSync(join(tmpdir(), 'p66-home-'))
process.env.MACRO_MEMORY_HOME = home
process.env.DSH_HOME = join(home, 'dsh-home')

const S = await import('../lib/macro/store.js')
const { appendLine } = await import('../lib/core/jsonl.js')
const C = await import('../lib/core/client.js')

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

// A1/A2：半行后面追加，新条必须读得回来
const torn = join(home, 'torn.jsonl')
writeFileSync(torn, '{"a":1}\n{"a":2', 'utf8')
const w1 = S.appendJsonlDetail(torn, { a: 3 })
const after = S.readJsonlDetail(torn)
check('A1 半行之后的追加没被吃掉', w1.ok === true && after.entries.some((e) => e.a === 3), JSON.stringify(after.entries))
check('A2 半行仍按坏行对待（不伪造一条完整的）', after.badLines === 1, `badLines=${after.badLines}`)

// A3：本来就有换行，不许插空行
const clean = join(home, 'clean.jsonl')
writeFileSync(clean, '{"a":1}\n', 'utf8')
appendLine(clean, '{"a":2}')
check('A3 已经是换行结尾时不插空行', readFileSync(clean, 'utf8') === '{"a":1}\n{"a":2}\n', JSON.stringify(readFileSync(clean, 'utf8')))

// A4：新文件与空文件都不许多一个换行
const fresh = join(home, 'nested', 'fresh.jsonl')
appendLine(fresh, '{"a":1}')
const blank = join(home, 'blank.jsonl')
writeFileSync(blank, '', 'utf8')
appendLine(blank, '{"a":1}')
check(
  'A4 新文件/空文件开头不多换行',
  readFileSync(fresh, 'utf8') === '{"a":1}\n' && readFileSync(blank, 'utf8') === '{"a":1}\n',
  `${JSON.stringify(readFileSync(fresh, 'utf8'))} / ${JSON.stringify(readFileSync(blank, 'utf8'))}`,
)

// A5：离线队列的半行不能把新排的写一起吞掉
const dataDir = join(home, 'data')
mkdirSync(dataDir, { recursive: true })
writeFileSync(join(dataDir, 'pending.jsonl'), '{"tool":"remember","args":"半截', 'utf8')
const queued = C.enqueuePending(dataDir, { requestId: 'r-p66', tool: 'remember', args: { text: '新的一条' }, cwd: home })
const pending = C.readPending(dataDir)
check(
  'A5 离线队列有半行时，新排的写仍读得回来',
  queued === true && pending.some((it) => it.requestId === 'r-p66'),
  JSON.stringify(pending),
)

// A6：追加只有一个出口
const files = [
  'lib/macro/store.js',
  'lib/macro/neighbor.js',
  'lib/macro/secret.js',
  'lib/core/client.js',
  'lib/core/serve.js',
  'lib/core/breadcrumb.js',
]
const naked = files.filter((f) => readFileSync(join(ROOT, f), 'utf8').includes('appendFileSync'))
check('A6 六个追加点都走 core/jsonl.js，没有裸的 appendFileSync', naked.length === 0, naked.join(','))

console.log(`\n结果：${pass}/${pass + fail} PASS`)
process.exit(fail === 0 ? 0 : 1)
