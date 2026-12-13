import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

let pass = 0
const fails = []
const ok = (cond, name, extra = '') => {
  if (cond) { pass += 1; console.log('PASS ' + name) }
  else { fails.push(name); console.log('FAIL ' + name + (extra ? ' ' + extra : '')) }
}

const home = mkdtempSync(join(tmpdir(), 'probe-mute-'))
const ws = mkdtempSync(join(tmpdir(), 'probe-mute-ws-'))
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ dataDir: join(home, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const exec = { cwd: ws, agentId: 'tester', sessionId: 's1' }
const kw = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8']
const mk = async (t) => String((await eng.call('memory_remember', { content: t, project: '寅', keywords: kw, importance: 2 }, exec))?.text ?? '')
const a = (await mk('寅项目 甲条')).match(/id=([0-9a-z-]+)/i)?.[1] ?? ''
const b = (await mk('寅项目 乙条')).match(/id=([0-9a-z-]+)/i)?.[1] ?? ''
const run = (args) => eng.call('memory_link', { id: a, ...args }, exec).then((r) => String(r?.text ?? ''))

const muteOne = await run({ action: 'mute', a, b })
ok(muteOne.includes('星图还没巡到'), 'M1 静音失败要说清「星图还没巡到」', muteOne.split('\n')[0])
ok(!/摘掉\s*\d+\s*跳/.test(muteOne), 'M2 不许把失败报成「摘掉 N 跳」', muteOne.split('\n')[0])

const mutePair = await run({ action: 'mute', pairs: [[a, b]] })
ok(mutePair.includes('星图还没巡到'), 'M3 pairs 路径同样说清', mutePair.split('\n')[0])

// [local-patch 2026-12-13 P135] 一次给超过 20 对：只做前 20 对，但必须说出来。
// 原来多对走 runMuteBatch 时把 mutePairsOf 攒的 notes 整段丢掉，回执只说「这批 20 跳」——
// 用户给了 25 对，剩下 5 对没做、也没有一句交代。
const many = Array.from({ length: 25 }, () => [a, b])
const muteMany = await run({ action: 'mute', pairs: many })
ok(muteMany.includes('一次最多 20 对'), 'M4 超过 20 对要说清只做前 20 对', muteMany.split('\n').slice(0, 2).join(' / '))
ok(muteMany.includes('给了 25 对'), 'M5 说清原来给了多少对', muteMany.split('\n').slice(0, 2).join(' / '))
ok(muteMany.includes('这批 20 跳'), 'M6 批量回执仍然点明这次处理了几跳', muteMany.split('\n')[0])

eng.close()
try { rmSync(home, { recursive: true, force: true }) } catch {}
try { rmSync(ws, { recursive: true, force: true }) } catch {}
console.log(fails.length === 0 ? 'ALL PASS' : 'FAILURES: ' + fails.length)
if (fails.length !== 0) process.exitCode = 1
