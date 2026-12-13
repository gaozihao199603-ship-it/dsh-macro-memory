// P137：待补连线队列是工作区级的，别人 private 的一对也会排在里面。
// 以前谁调 memory_audit(scope:"links") 都能拿到那两条 8 位 id。
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const ws = mkdtempSync(join(tmpdir(), 'probe-audit-hidden-'))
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
  const h1 = idOf(await eng.call('memory_remember', { content: '甲的私密一：代号海豚。', level: 'fact', project: 'p137', scope: 'private', keywords: ['甲','私密','代号','p137h','x','y','z','w'], importance: 2 }, as('A')))
  const h2 = idOf(await eng.call('memory_remember', { content: '甲的私密二：交付在周四。', level: 'fact', project: 'p137', scope: 'private', keywords: ['甲','私密','交付','p137h','x','y','z','w'], importance: 2 }, as('A')))
  await eng.call('memory_remember', { content: '乙的公开事实：周四开会。', level: 'fact', project: 'p137', keywords: ['乙','公开','开会','p137h','x','y','z','w'], importance: 1 }, as('B'))
  const made = text(await eng.call('memory_link', { action: 'link', a: h1, b: h2, note: '私密关联' }, as('A')))
  assert.match(made, /排队/, 'A 的连线应该进待补队列：' + made.slice(0, 120))

  const own = text(await eng.call('memory_audit', { scope: 'links' }, as('A')))
  const other = text(await eng.call('memory_audit', { scope: 'links' }, as('B')))

  check('L1 主人自己看队列，两条 8 位 id 都在', () => {
    assert.ok(own.includes(h1.slice(0, 8)) && own.includes(h2.slice(0, 8)), own.slice(0, 200))
  })
  check('L2 别人 private 的那一对，id 一个字都不许出现在别人的审计里', () => {
    assert.ok(!other.includes(h1.slice(0, 8)), '漏出 h1：' + other.slice(0, 240))
    assert.ok(!other.includes(h2.slice(0, 8)), '漏出 h2：' + other.slice(0, 240))
  })
  check('L3 队列整批都不可见时，要说清是别人的 private，而不是「没有欠账」', () => {
    assert.match(other, /涉及别人的 private 记忆/)
    assert.match(other, /不列 id/)
    assert.match(other, /补不了/)
    assert.doesNotMatch(other, /0 条（星图那边都连上了/)
  })
  check('L4 主人自己那份不许出现「不在你的可见范围」', () => {
    assert.doesNotMatch(own, /不在你的可见范围/)
  })
  const ownPanel = text(await eng.call('memory_admin', { action: 'links' }, as('A')))
  const otherPanel = text(await eng.call('memory_admin', { action: 'links' }, as('B')))
  check('L6 面板这条门也一样：别人看不到那两条 id', () => {
    assert.ok(!otherPanel.includes(h1.slice(0, 8)), '面板漏出 h1：' + otherPanel.slice(0, 240))
    assert.ok(!otherPanel.includes(h2.slice(0, 8)), '面板漏出 h2：' + otherPanel.slice(0, 240))
  })
  check('L7 面板少列了要说清是可见范围之外，不是「没有欠账」', () => {
    assert.match(otherPanel, /不在你的可见范围/)
    assert.doesNotMatch(otherPanel, /待补连线：0 条/)
  })
  // 自己那一轮会顺手补连，队列可能被消化掉——所以这里钉的是「不把可见的算成不可见」，
  // 而不是「一定还列着这两条」。是否列得出来由 L1 的审计面板负责。
  check('L8 主人自己的面板不把看得见的条目说成可见范围之外', () => {
    assert.doesNotMatch(ownPanel, /不在你的可见范围/)
  })

  const ownFix = text(await eng.call('memory_link', { action: 'fixDebt' }, as('A')))
  const otherFix = text(await eng.call('memory_link', { action: 'fixDebt' }, as('B')))
  check('L9 别人跑 fixDebt 不许碰、也不许点名你看不见的那一对', () => {
    assert.ok(!otherFix.includes(h1.slice(0, 8)), 'fixDebt 漏出 h1：' + otherFix.slice(0, 240))
    assert.ok(!otherFix.includes(h2.slice(0, 8)), 'fixDebt 漏出 h2：' + otherFix.slice(0, 240))
  })
  check('L10 fixDebt 少扫了要说清是可见范围之外、一条都没动', () => {
    assert.match(otherFix, /不在你的可见范围/)
    assert.match(otherFix, /一条都没动/)
  })

  check('L5 别人那份不许把这些欠账算成「你这个工作区的待补连线」', () => {
    assert.doesNotMatch(other, /条连线还在待补队列里/)
  })
} finally {
  try { rmSync(ws, { recursive: true, force: true }) } catch {}
}
console.log(`\n${pass} passed, ${fails.length} failed`)
if (fails.length > 0) process.exit(1)
