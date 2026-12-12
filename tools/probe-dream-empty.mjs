// [0.65.0-dev · P30] 判据：空窗口不许「开一场没有内容的梦」。
//
// 病根在 collectDreamRounds 无条件 push 了一个空的 topic 轮：于是 rounds.length 永远 ≥ 1，
// startWindowDream 里 `rounds.length === 0` 那一支（noRounds）永远走不到。结果是新窗口
// 一条记忆都没有时，memory_dream 照样 claim 租约、写 plan、把一整轮 dream 指令塞进会话——
// 烧掉一次模型轮次，回执还说「已触发」。这里钉四件事：
//   E1 零记忆：返回 false、reason=noRounds、一条消息都不发、租约不落、last_dream_time 盖上
//   E2 有记忆：正对照，照样能开（别把空判定误扩成「永远不开」）
//   E3 直接调 collectDreamRounds：空库必须回 []
//   E4 源码形状：topic 轮只在真有 topic 时才 push
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'
import { readFileSync } from 'node:fs'

process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'p30-dsh-'))
const M = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)
const ENGINE = readFileSync(join(root, 'vendor', 'meow-memory', 'lib', 'index.js'), 'utf8')

let pass = 0
let fail = 0
const ok = (name, cond, detail = '') => {
  if (cond) { pass += 1; console.log(`PASS ${name}${detail === '' ? '' : ` · ${detail}`}`) }
  else { fail += 1; console.log(`FAIL ${name}${detail === '' ? '' : ` · ${detail}`}`) }
}

const mkHome = (tag) => {
  const ws = mkdtempSync(join(tmpdir(), `p30-ws-${tag}-`))
  mkdirSync(join(ws, '.dsh-meow'), { recursive: true })
  return ws
}
const ctx = { logger: { info() {}, warn() {}, error() {}, debug() {} } }
const fakeAgent = (ws, sid, sent) => ({
  session: { header: { id: sid, cwd: ws } },
  followup(msg) { sent.push(msg) },
  steer(msg) { sent.push(msg) },
})

const cleanup = []
try {
  // ── E1 空窗口 ────────────────────────────────────────────────────────
  {
    const ws = mkHome('empty')
    cleanup.push(ws)
    const sent = []
    const trace = {}
    const seedDb = M.getDb(ws, '.dsh-meow')
    // 真实自动 sweep 只在「有过事件的窗口」上跑；先按同一路径建出窗口行，
    // 才能验证空窗口被收尾时会把 last_dream_time 盖上（否则连行都没有）。
    seedDb.touchWindow('sess-p30-empty', ws, Date.now() - 1000)
    const started = M.startWindowDream(ctx, fakeAgent(ws, 'sess-p30-empty', sent), ws, '.dsh-meow', () => {}, 30, trace)
    const db = M.getDb(ws, '.dsh-meow')
    const win = db.getWindow('sess-p30-empty')
    ok('E1a 空窗口不启动', started === false, `started=${started}`)
    ok('E1b 原因说清是「没轮次」而不是别的', trace.reason === 'noRounds', String(trace.reason))
    ok('E1c 一条 dream 消息都不发（不烧模型轮次）', sent.length === 0, `sent=${sent.length}`)
    ok('E1d 不留下半开租约', db.getDreamLease('sess-p30-empty') === null, JSON.stringify(db.getDreamLease('sess-p30-empty')))
    ok('E1e 盖上 last_dream_time，免得同一个空窗口反复尝试', Number(win?.last_dream_time ?? 0) > 0, String(win?.last_dream_time))
  }

  // ── E3 直接调 collectDreamRounds ─────────────────────────────────────
  {
    const ws = mkHome('rounds')
    cleanup.push(ws)
    const db = M.getDb(ws, '.dsh-meow')
    const rounds = M.collectDreamRounds(db, 'sess-p30-rounds', ws, '.dsh-meow', 30)
    ok('E3 空库的轮次清单是空的（不再塞一个空 topic 轮）', Array.isArray(rounds) && rounds.length === 0, JSON.stringify(rounds))
  }

  // ── E2 有记忆时的正对照 ──────────────────────────────────────────────
  {
    const ws = mkHome('one')
    cleanup.push(ws)
    const sid = 'sess-p30-one'
    const db = M.getDb(ws, '.dsh-meow')
    db.insert({ level: 'fact', content: 'P30 正对照：这条属于本窗口，dream 应该照常开工。', project: '全局', source_session: sid })
    const sent = []
    const trace = {}
    const started = M.startWindowDream(ctx, fakeAgent(ws, sid, sent), ws, '.dsh-meow', () => {}, 30, trace)
    ok('E2a 有记忆时照常启动', started === true, `started=${started} reason=${String(trace.reason)}`)
    ok('E2b 真的发出了一轮整理消息', sent.length === 1, `sent=${sent.length}`)
    const lease = db.getDreamLease(sid)
    ok('E2c 租约在', lease !== null && lease.owner !== '')
    db.releaseDream(sid)
  }

  // ── E4 源码形状 ─────────────────────────────────────────────────────
  {
    const guard = /if \(topic\.length > 0\) rounds\.push\(\{ kind: "topic", groups: groupByProject\(topic\) \}\);/.test(ENGINE)
    ok('E4 topic 轮只在真有 topic 时才进清单', guard, guard ? 'ok' : '源码里还是无条件 push')
  }
} finally {
  for (const ws of cleanup) {
    try { rmSync(ws, { recursive: true, force: true, maxRetries: 5 }) } catch {}
  }
}

console.log('---')
console.log(`probe-dream-empty: ${pass} 通过 / ${fail} 失败`)
process.exit(fail === 0 ? 0 : 1)
