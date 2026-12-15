#!/usr/bin/env node
// 取代链的另一半：接手它的那条如果是别人的 private 记忆，链不许说「被删了」。
//
// 为什么单开一支：`chain.js` 的 `mine` 有三种状态（exact / absent / ambiguous），但
// 「可见集里查不到」有两种完全不同的原因——真的不在了，还是它藏在别人的 private 里。
// 前者让人去重写，后者让人别照着前缀改（改也可能改错），两种建议相反，混成一句就是假话。
import { root } from './_root.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const tmpHome = mkdtempSync(join(tmpdir(), 'macro-chain-hidden-home-'))
process.env.DSH_HOME = tmpHome
const ws = mkdtempSync(join(tmpdir(), 'macro-chain-hidden-ws-'))
process.on('exit', () => {
  try { rmSync(tmpHome, { recursive: true, force: true }) } catch {}
  try { rmSync(ws, { recursive: true, force: true }) } catch {}
})

const meow = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)
const chain = await import(pathToFileURL(join(root, 'lib', 'macro', 'chain.js')).href)

let pass = 0
let fail = 0
function check(label, ok, extra) {
  if (ok) {
    pass += 1
    console.log(`PASS  ${label}${extra === undefined ? '' : `  ${extra}`}`)
  } else {
    fail += 1
    console.log(`FAIL  ${label}${extra === undefined ? '' : `  ${extra}`}`)
  }
}
const clip = (s, n = 180) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n)

const DIR = '.dsh-meow-chain-hidden'
const db = meow.getDb(ws, DIR)
const OLD_ID = 'chnhid01-1111-2222-3333-444444444444'
const NEW_ID = 'chnhid02-1111-2222-3333-444444444444'
const HEAD = '接手者正文开头：这条是别人的私事'

db.insert({
  id: OLD_ID,
  level: 'fact',
  title: '旧结论',
  content: `旧结论正文。\n（已被取代：${NEW_ID.slice(0, 8)}「${HEAD}」, 2026-12-13）`,
  project: '探针链私事',
  keywords: ['链', '私事'],
  importance: 2,
  status: 'stale',
  created_at: Date.parse('2026-01-01T00:00:00.000Z'),
})
db.insert({
  id: NEW_ID,
  level: 'fact',
  title: '新结论',
  content: `${HEAD}，不该被别的 agent 看见。`,
  project: '探针链私事',
  keywords: ['链', '私事'],
  importance: 2,
  status: 'active',
  created_at: Date.parse('2026-01-01T00:05:00.000Z'),
})

const open = chain.successionOf({ workspace: ws, dir: DIR, id: OLD_ID })
check('CH1 不带隐藏集时认出接手者（exact）', open.mine?.state === 'exact' && open.mine?.hits === 1, JSON.stringify(open.mine))

const hidden = new Set([NEW_ID.slice(0, 8)])
const blind = chain.successionOf({ workspace: ws, dir: DIR, id: OLD_ID, hidden })
check('CH2 接手者在隐藏集里 → 状态是 hidden，不是 absent', blind.mine?.state === 'hidden', JSON.stringify(blind.mine))

const noteOpen = chain.successionNote({ workspace: ws, dir: DIR, id: OLD_ID })
const noteBlind = chain.successionNote({ workspace: ws, dir: DIR, id: OLD_ID, hidden })
check(
  'CH3 回执说「是别人的 private」，不说「被删了或搬走了」',
  noteBlind.includes('private') && !noteBlind.includes('不在库里') && noteOpen.includes('已被'),
  clip(noteBlind),
)

// [local-patch 2026-12-16 P365] 生产环境的 hidden 集合装的是完整 id，不是 8 位前缀。
// 之前 isHiddenId 只做 s.startsWith(h)（短前缀 → 长隐藏 id 永远 false），会把 private 接手者说成缺席。
const fullHidden = new Set([NEW_ID])
const fullBlind = chain.successionOf({ workspace: ws, dir: DIR, id: OLD_ID, hidden: fullHidden })
check(
  'CH4 隐藏集是完整 id 时也认出接手者是 hidden（不是 absent）',
  fullBlind.mine?.state === 'hidden',
  JSON.stringify(fullBlind.mine),
)
const fullNote = chain.successionNote({ workspace: ws, dir: DIR, id: OLD_ID, hidden: fullHidden })
check(
  'CH5 隐藏集是完整 id 时回执仍说 private，不说被删/搬走',
  fullNote.includes('private') && !fullNote.includes('不在库里'),
  clip(fullNote),
)

meow.closeAllDbs?.()
console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'}  ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
