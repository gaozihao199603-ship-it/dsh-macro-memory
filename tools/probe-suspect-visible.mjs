// P142：错边账 / 修过账是工作区级文件，面板要把别人 private 的跳略掉并说清略了几条。
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const home = mkdtempSync(join(tmpdir(), 'p142-home-'))
process.env.DSH_HOME = home
const ws = mkdtempSync(join(tmpdir(), 'p142-ws-'))

const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const { neighborSuspectPath, neighborFixesPath } = await import(pathToFileURL(at('lib', 'macro', 'store.js')).href)
const { readSuspectPanel } = await import(pathToFileURL(at('lib', 'macro', 'neighbor.js')).href)

let passed = 0
const failures = []
const ok = (cond, name, extra = '') => {
  if (cond) {
    passed += 1
    console.log(`PASS ${name}`)
  } else {
    failures.push(`${name} ${extra}`)
    console.log(`FAIL ${name} ${extra}`)
  }
}

const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const execA = { cwd: ws, agentId: 'A', sessionId: 'sA' }
const execB = { cwd: ws, agentId: 'B', sessionId: 'sB' }

const idOf = (r) => {
  const m = /id=([0-9a-z-]+)/i.exec(String(r?.text ?? r))
  return m === null ? '' : m[1]
}
const a1 = idOf(await eng.call('memory_remember', { content: 'P142甲：私密一边的账不要外泄', project: 'p142', importance: 3, keywords: ['p142'], scope: 'private' }, execA))
const a2 = idOf(await eng.call('memory_remember', { content: 'P142乙：另有别人看不见的那条', project: 'p142', importance: 3, keywords: ['p142'], scope: 'private' }, execA))
// id 前 8 位是「同一毫秒段」的 base36：同一秒连写会撞前缀，账里按前缀存就分不清是谁。
// 这里让公开条目晚一点写，先把「不撞前缀时公开跳照旧列出来」这条判据钉住；撞前缀的隐私优先另见 P142i。
await new Promise((r) => setTimeout(r, 30))
const o1 = idOf(await eng.call('memory_remember', { content: 'P142丙：公开条目一，门口灯换成声控', project: 'p142', importance: 2, keywords: ['p142'], scope: 'workspace' }, { cwd: ws }))
const o2 = idOf(await eng.call('memory_remember', { content: 'P142丁：公开条目二，备用钥匙在前台', project: 'p142', importance: 2, keywords: ['p142'], scope: 'workspace' }, { cwd: ws }))
ok(a1 !== '' && a2 !== '' && o1 !== '' && o2 !== '' && a1 !== a2, 'P142a 四条夹具都写进去了', `${a1} ${a2} ${o1} ${o2}`)

const k = (x, y) => `${x.slice(0, 8)}|${y.slice(0, 8)}`
const suspect = { v: 1, at: new Date().toISOString(), round: 3, edges: {} }
suspect.edges[k(a1, a2)] = { n: 5, first: 1, last: 3 }
suspect.edges[k(o1, o2)] = { n: 4, first: 1, last: 3 }
const sFile = neighborSuspectPath(ws)
mkdirSync(dirname(sFile), { recursive: true })
writeFileSync(sFile, JSON.stringify(suspect), 'utf8')
const fixes = { at: new Date().toISOString(), fixes: {} }
fixes.fixes[k(a1, a2)] = { a: a1.slice(0, 8), b: a2.slice(0, 8), at: '2026-12-13T10:00:00.000Z', round: 3, cleared: 1, times: 1, note: 'P142 摘过一跳' }
fixes.fixes[k(o1, o2)] = { a: o1.slice(0, 8), b: o2.slice(0, 8), at: '2026-12-13T09:00:00.000Z', round: 2, cleared: 1, times: 1, note: '' }
const fFile = neighborFixesPath(ws)
mkdirSync(dirname(fFile), { recursive: true })
writeFileSync(fFile, JSON.stringify(fixes), 'utf8')

const seen = async (exec) => String((await eng.call('memory_admin', { action: 'suspect' }, exec))?.text ?? '')
const panelA = await seen(execA)
const panelB = await seen(execB)

ok(panelA.includes(a1.slice(0, 8)) && panelA.includes(a2.slice(0, 8)), 'P142b 自己看得见自己那两跳', panelA.slice(0, 200))
ok(!panelB.includes(a1.slice(0, 8)) && !panelB.includes(a2.slice(0, 8)) && !panelB.includes(a1), 'P142c 别人 private 的 id 一个都不出现', panelB.slice(0, 240))
ok(panelB.includes('不在你的可见范围里'), 'P142d 要说清有几跳没给看', panelB.slice(0, 240))
ok(panelB.includes(o1.slice(0, 8)) && panelB.includes(o2.slice(0, 8)), 'P142e 公开那两跳照旧列出来', panelB.slice(0, 240))
ok(panelB.includes('另有 1 跳摘过的不在你的可见范围里'), 'P142f 修过账里那一条也要略', panelB.slice(0, 300))

const directA = readSuspectPanel({ workspace: ws, hidden: null })
const directB = readSuspectPanel({ workspace: ws, hidden: new Set([a1, a2]) })
ok(directA.body.includes(a1.slice(0, 8)) && !directB.body.includes(a1.slice(0, 8)), 'P142g 纯函数口径一致（有 hidden 才收窄）')
ok(directB.body.includes(o1.slice(0, 8)), 'P142h 收窄之后公开条目还在')

console.log(failures.length === 0 ? `ALL PASS — ${passed} passed` : `FAILURES: ${failures.length}`)
process.exit(failures.length === 0 ? 0 : 1)
