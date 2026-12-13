/**
 * 评测读数要出处：memory_remember / memory_update 写进带 hit@N、MRR、recall@N 的数字时，
 * 如果正文里没点明是哪把尺子（README / docs / 文件:行），回执要提醒一句。
 *
 * 起因：库里曾写下「0.56 是 200 题子集」这种错误口径——数字本身没错，错在没说清它是哪把尺子。
 * 全程临时目录，不碰真实记忆库。
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'bench-source-'))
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
const exec = { cwd: ws, agentId: 'probe', sessionId: 'p75' }
const KW = ['读数', '口径', '评测', '检索', '命中率', '基准', '出处', '核对']

async function remember(content) {
  const res = await eng.call('memory_remember', { content, level: 'fact', project: 'bench', importance: 2, keywords: KW }, exec)
  const text = String(res?.text ?? '')
  const hit = /id=([0-9a-z]+-[0-9a-f]+)/.exec(text)
  return { text, id: hit ? hit[1] : '' }
}

await ok('C1 带读数没出处：回执要点明「没写是哪把尺子」', async () => {
  const out = await remember('中文检索 hit@1 0.5696，比词法高 6 个点。')
  assert.match(out.text, /没写是哪把尺子/, out.text)
  assert.match(out.text, /README|EVAL-CLAIMS/, out.text)
})

await ok('C2 同一句补了出处：不再提醒', async () => {
  const out = await remember('中文检索 hit@1 0.5696，比词法高 6 个点（见 README:303）。')
  assert.doesNotMatch(out.text, /没写是哪把尺子/, out.text)
})

await ok('C3 普通数字/日期不吵', async () => {
  const out = await remember('周会改到 2026-12-20 下午 3 点，参会 6 人，会议室 302。')
  assert.doesNotMatch(out.text, /没写是哪把尺子/, out.text)
})

await ok('C4 memory_update 改正文同样提醒', async () => {
  const made = await remember('一条待改写的普通记录：发布窗口在周四。')
  const res = await eng.call(
    'memory_update',
    { id: made.id, content: '英文检索 MRR 0.6022、hit@20 0.8726，明显强于旧版。' },
    exec,
  )
  const text = String(res?.text ?? '')
  assert.match(text, /没写是哪把尺子/, text)
})

eng.close?.()
console.log(`\nALL PASS ${passed}/${passed}`)
