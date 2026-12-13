/**
 * 版本历史看得见：memory_read(history:true) 把 memory_validity 的区间读成时间线。
 * 起因：写路径每次改动都闭合旧区间、开新行，可读路径只有 memory_update(restore:N) 这一条盲退路——
 * 人看不到 N 是哪一版、哪一句，等于历史只写不读。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'read-history-'))
const home = join(tmp, 'home')
const ws = join(tmp, 'ws')
mkdirSync(home, { recursive: true })
mkdirSync(ws, { recursive: true })
process.env.DSH_HOME = home

let passed = 0
async function ok(name, fn) {
  try {
    await fn()
  } catch (err) {
    console.log('FAIL ' + name + ' — ' + (err?.message || err))
    throw err
  }
  passed += 1
  console.log('PASS ' + name)
}

const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({
  dataDir: join(tmp, 'data'),
  homeDir: home,
  projectDir: '.dsh-meow',
  meow: { autoMigrate: false },
})
eng.trust(ws)
const exec = { cwd: ws, agentId: 'probe', sessionId: 'p76' }
const KW = ['版本', '历史', '时间线', '回溯', '改动', '探针', '夹具', '读取']

async function remember(content, agent = 'probe') {
  const res = await eng.call(
    'memory_remember',
    { content, level: 'fact', project: 'hist', importance: 2, keywords: KW },
    { ...exec, agentId: agent },
  )
  const text = String(res?.text ?? '')
  const hit = /id=([0-9a-z]+-[0-9a-f]+)/.exec(text)
  assert.ok(hit, text)
  return hit[1]
}

const id = await remember('历史夹具第一版：发布窗口在凌晨两点，回滚由我负责。')
await eng.call('memory_update', { id, content: '历史夹具第二版：发布窗口改到凌晨三点，回滚还是我。' }, exec)
await eng.call('memory_update', { id, content: '历史夹具第三版：发布窗口定在周四上午十点，回滚交给运维。' }, exec)

const historyLines = (text) => {
  const all = String(text ?? '').split('\n')
  const at = all.findIndex((l) => l.startsWith('版本历史'))
  if (at < 0) return null
  const out = []
  for (const line of all.slice(at + 1)) {
    if (line.startsWith('可 restore') || line.startsWith('启用 restore') || line.startsWith('如果你确实需要')) break
    if (line.trim().length > 0) out.push(line)
  }
  return out
}
const restoreLines = (text) => {
  const all = String(text ?? '').split('\n')
  const at = all.findIndex((l) => l.startsWith('可 restore'))
  if (at < 0) return null
  const out = []
  for (const line of all.slice(at + 1)) {
    if (line.startsWith('如果你确实需要')) break
    if (line.trim().length > 0) out.push(line)
  }
  return out
}

let read = null
await ok('H1 history:true 带回三段，旧→新，末段标当前', async () => {
  read = await eng.call('memory_read', { id, history: true }, exec)
  const lines = historyLines(read?.text)
  assert.ok(lines, String(read?.text))
  assert.equal(lines.length, 3, JSON.stringify(lines))
  assert.match(lines[0], /第一版/, lines[0])
  assert.match(lines[1], /第二版/, lines[1])
  assert.match(lines[2], /第三版/, lines[2])
  assert.equal(lines.filter((l) => l.includes('←当前')).length, 1, String(lines))
  assert.equal(lines[2].includes('←当前'), true, String(lines[2]))
  assert.match(lines[0], /→/, lines[0])
})

await ok('H2 默认读取不带时间线（不多话）', async () => {
  const plain = await eng.call('memory_read', { id }, exec)
  assert.equal(historyLines(plain?.text), null, String(plain?.text))
  assert.doesNotMatch(String(plain?.text ?? ''), /版本历史/, String(plain?.text))
})

await ok('H2b restore 预览单独成段，不混进版本条数', async () => {
  const lines = restoreLines(read?.text)
  assert.ok(lines, String(read?.text))
  assert.equal(lines.length >= 1, true, JSON.stringify(lines))
  assert.match(lines[0], /第二版|第一版/, lines[0])
})

await ok('H3 超过 10 段只给最近 10 段，并说清更早还有几段', async () => {
  const many = await remember('历史上限夹具第 1 版：起点的正文。')
  for (let i = 2; i <= 13; i += 1) {
    await eng.call('memory_update', { id: many, content: `历史上限夹具第 ${i} 版：第 ${i} 次改动后的正文。` }, exec)
  }
  const res = await eng.call('memory_read', { id: many, history: true }, exec)
  const lines = historyLines(res?.text)
  assert.ok(lines, String(res?.text))
  assert.equal(lines.length, 11, String(lines.length))
  assert.match(lines[0], /更早还有 3 段没列出/, lines[0])
  const versions = lines.slice(1)
  assert.equal(versions.length, 10, String(versions.length))
  assert.match(versions[versions.length - 1], /第 13 版/, versions[versions.length - 1])
})

await ok('H4 别人的 private：整条读不到，时间线也不给', async () => {
  const made = await eng.call(
    'memory_remember',
    { content: '历史私有夹具：把这条留在 probe 自己名下。', level: 'fact', project: 'hist', importance: 2, keywords: KW, scope: 'private' },
    exec,
  )
  const mine = /id=([0-9a-z]+-[0-9a-f]+)/.exec(String(made?.text ?? ''))[1]
  const other = { cwd: ws, agentId: 'other', sessionId: 'p76-other' }
  const res = await eng.call('memory_read', { id: mine, history: true }, other)
  const text = String(res?.text ?? '')
  assert.doesNotMatch(text, /历史私有夹具/, text)
  assert.equal(historyLines(text), null, text)
})


await ok('H5 as_of 读那一刻的版本：正文是旧的，时间线标在旧那一段', async () => {
  const made = await remember('回溯夹具第一版：窗口在两点，回滚由我负责。')
  const t1 = new Date().toISOString()
  await new Promise((r) => setTimeout(r, 1100))
  await eng.call('memory_update', { id: made, content: '回溯夹具第二版：窗口改到三点。' }, exec)
  const old = await eng.call('memory_read', { id: made, history: true, as_of: t1 }, exec)
  const text = String(old?.text ?? '')
  assert.match(text, /第一版/, text)
  const prefix = text.split('版本历史')[0]
  assert.doesNotMatch(prefix, /第二版：/, prefix)
  assert.match(text, /as_of=/, text)
  assert.match(text, /那一刻生效的这一版/, text)
  const lines = historyLines(old?.text)
  assert.ok(lines, text)
  assert.equal(lines.filter((l) => l.includes('←as_of 时生效')).length, 1, JSON.stringify(lines))
  assert.equal(lines[0].includes('←as_of 时生效'), true, JSON.stringify(lines))
  assert.equal(lines.filter((l) => l.includes('←当前')).length, 0, JSON.stringify(lines))
})

await ok('H5b as_of 已经带了 history:true，就不要再叫人多加一次', async () => {
  const made = await remember('回溯提示夹具：先写一版。')
  const t1 = new Date().toISOString()
  await new Promise((r) => setTimeout(r, 1100))
  await eng.call('memory_update', { id: made, content: '回溯提示夹具：改到第二版。' }, exec)
  const got = await eng.call('memory_read', { id: made, history: true, as_of: t1 }, exec)
  const text = String(got?.text ?? '')
  assert.doesNotMatch(text, /再加 history:true/, text)
  assert.match(text, /版本历史（旧 → 新/, text)
})

await ok('H5c as_of 没带 history：提示可以再加，说得对', async () => {
  const made = await remember('回溯提示夹具二：先写一版。')
  const t1 = new Date().toISOString()
  await new Promise((r) => setTimeout(r, 1100))
  await eng.call('memory_update', { id: made, content: '回溯提示夹具二：改到第二版。' }, exec)
  const got = await eng.call('memory_read', { id: made, as_of: t1 }, exec)
  const text = String(got?.text ?? '')
  assert.match(text, /再加 history:true/, text)
  assert.doesNotMatch(text, /版本历史（旧 → 新/, text)
})

await ok('H6 as_of 早于创建：明说那时还没这条，不拿现在顶替', async () => {
  const made = await remember('回溯夹具：晚于某一刻才建。')
  const long = await eng.call('memory_read', { id: made, as_of: '2020-01-01' }, exec)
  const text = String(long?.text ?? '')
  assert.match(text, /还没建/, text)
  assert.match(text, /还没建/, text)
  assert.doesNotMatch(text, /晚于某一刻才建/, text)
})

await ok('H7 as_of 日期不存在：拒绝，不顺延', async () => {
  let err = ''
  try {
    await eng.call('memory_read', { id, as_of: '2026-02-30' }, exec)
  } catch (e) {
    err = e instanceof Error ? e.message : String(e)
  }
  assert.match(err, /memory_read: as_of 的日期/, err)
  assert.match(err, /不存在/, err)
})

eng.close?.()
console.log(`\nALL PASS ${passed}/${passed}`)
