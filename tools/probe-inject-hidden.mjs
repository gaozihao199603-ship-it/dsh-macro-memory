// P139：注入账本（dream-debug.log）是按工作区落盘的，行里写的是 id8 / picks / drops。
// 同一个工作区的另一个 agent 打开 memory_admin(action="inject") 时，会看到别人 private 条目的 id。
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const { createAdmin } = await import(pathToFileURL(at('lib', 'macro', 'defs', 'admin.js')).href)
const ws = mkdtempSync(join(tmpdir(), 'probe-inject-hidden-'))
const eng = await createMacroEngine({ dataDir: ws, homeDir: ws, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
eng.trust(ws)
const as = (who) => ({ cwd: ws, agentId: who })
const idOf = (r) => String(r?.text ?? '').match(/id=([0-9a-z-]+)/)?.[1] ?? ''
const text = (r) => String(r?.text ?? '')

let pass = 0
const fails = []
const check = (name, fn) => {
  try { fn(); pass += 1; console.log('PASS', name) } catch (err) { fails.push(name); console.log('FAIL', name, String(err?.message ?? err).split('\n')[0]) }
}

try {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const secret = idOf(await eng.call('memory_remember', { content: 'P139 甲的秘密：抽屉钥匙在花盆底下。', level: 'fact', project: 'p139', scope: 'private', keywords: ['甲', '秘密', '钥匙', 'p139i', 'x', 'y', 'z', 'w'], importance: 3 }, as('A')))
  // 两条 id 都带毫秒时间戳；同一毫秒写下的两条前 8 位会撞，遮掉别人那条时会把公开那条一起遮掉。
  await sleep(30)
  const open = idOf(await eng.call('memory_remember', { content: 'P139 乙的公开事：周会改到周四。', level: 'fact', project: 'p139', keywords: ['乙', '公开', '周会', 'p139i', 'x', 'y', 'z', 'w'], importance: 1 }, as('B')))
  assert.ok(secret !== '' && open !== '', '两条记忆都要写进库')
  assert.ok(secret.slice(0, 8) !== open.slice(0, 8), `两条 id 前缀要能分开，实得 ${secret.slice(0, 8)} / ${open.slice(0, 8)}`)

  mkdirSync(join(ws, '.dsh-meow'), { recursive: true })
  const line =
    `[2026-12-13T09:40:00.000Z] hit-chain sid=sess-A textLen=400 hit=yes floor=0.2 gated=0 ` +
    `picks=${secret.slice(0, 8)}:120:full:0:fact,${open.slice(0, 8)}:80:full:0:fact ` +
    `drops=${secret.slice(0, 8)}:0.30:floor,${open.slice(0, 8)}:0.20:floor\n` +
    `[2026-12-13T09:40:01.000Z] hit-chain sid=sess-A textLen=400 hit=yes floor=0.2 gated=0 ` +
    `picks=${secret.slice(0, 8)}:120:full:0:fact,${open.slice(0, 8)}:80:full:0:fact drops=-\n`
  writeFileSync(join(ws, '.dsh-meow', 'dream-debug.log'), line, 'utf8')

  const aPanel = text(await eng.call('memory_admin', { action: 'inject' }, as('A')))
  const bPanel = text(await eng.call('memory_admin', { action: 'inject' }, as('B')))

  check('I1 别人 private 的 id8 一个字都不许出现在我的注入账本里', () => {
    assert.ok(!bPanel.includes(secret.slice(0, 8)), 'B 的面板漏出 secret id8：' + bPanel.slice(0, 300))
  })
  check('I2 少了几处 id 要说清是可见范围之外，不是「没有」', () => {
    assert.match(bPanel, /不在你的可见范围/)
    assert.match(bPanel, /略去/)
  })
  check('I3 主人自己那份照旧能看见这几条', () => {
    assert.ok(aPanel.includes(secret.slice(0, 8)), 'A 的面板应当列出自己的 id8：' + aPanel.slice(0, 300))
    assert.doesNotMatch(aPanel, /不在你的可见范围/)
  })
  check('I4 同一条日志里看得见的条目照旧列出（别整段遮掉）', () => {
    assert.ok(bPanel.includes(open.slice(0, 8)), 'B 自己的 id8 应当还在：' + bPanel.slice(0, 300))
  })
  check('I5 遮掉的是 id，不是把这一轮说成没注入', () => {
    assert.match(bPanel, /注入 \d+ 字/)
    assert.doesNotMatch(bPanel, /没注入（/)
  })

  const adminOf = () =>
    createAdmin({
      flow: { flushNow: async () => ({}) },
      bridge: { call: async () => ({ text: '' }), tryCall: async () => ({ text: '' }), promptDeclarations: () => [] },
      config: { injectLeverage: true, injectLeverageWindow: 200 },
      meowDir: () => '.dsh-meow',
    })
  const adminExec = (hidden = null) => ({
    agent: { session: { header: { cwd: ws } } },
    visibility: { hidden },
  })
  const aGain = String(await adminOf().execute({ action: 'inject' }, adminExec()))
  const bGain = String(await adminOf().execute({ action: 'inject' }, adminExec(new Set([secret]))))

  check('P355a 增益账同样不许露出别人 private 的 id8', () => {
    assert.ok(!bGain.includes(secret.slice(0, 8)), 'B 的增益账漏出 secret id8：' + bGain.slice(-500))
  })
  check('P355b 增益账里自己看得见的条目照旧列出（不整段清空）', () => {
    assert.ok(bGain.includes(open.slice(0, 8)), 'B 的增益账应当保留 open id8：' + bGain.slice(-500))
  })
  check('P355c 正对照：主人自己仍能在增益账看到自己的条目', () => {
    assert.ok(aGain.includes(secret.slice(0, 8)), 'A 的增益账应当列出自己的 id8：' + aGain.slice(-500))
    assert.ok(aGain.includes(open.slice(0, 8)), 'A 的增益账应当列出 open id8：' + aGain.slice(-500))
  })
  check('P355d 增益账略去隐藏条次时要说清是可见范围之外', () => {
    const gainPart = bGain.includes('增益：') ? bGain.slice(bGain.indexOf('增益：')) : ''
    assert.match(gainPart, /不在你的可见范围/)
    assert.match(gainPart, /略去/)
  })

  writeFileSync(
    join(ws, '.dsh-meow', 'dream-debug.log'),
    line + `[2026-12-13T09:40:02.000Z] hit-chain sid=sess-A textLen=10 hit=yes floor=0.2 gated=0 picks=ghost.id:10:full:0:fact drops=-\n`,
    'utf8',
  )
  const dotBody = String(await adminOf().execute({ action: 'inject' }, adminExec(new Set(['ghost.id']))))
  check('P385 隐藏 id 含正则元字符时也要照样遮掉，不能因转义失效漏出去', () => {
    assert.ok(!dotBody.includes('ghost.id'), '带点的隐藏 id 漏出面板：' + dotBody.slice(0, 500))
    assert.match(dotBody, /不在你的可见范围/)
  })
} finally {
  try { rmSync(ws, { recursive: true, force: true }) } catch {}
}

console.log(`${pass} passed, ${fails.length} failed`)
if (fails.length > 0) process.exit(1)
