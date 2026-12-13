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

eng.close()
try { rmSync(home, { recursive: true, force: true }) } catch {}
try { rmSync(ws, { recursive: true, force: true }) } catch {}
console.log(fails.length === 0 ? 'ALL PASS' : 'FAILURES: ' + fails.length)
if (fails.length !== 0) process.exitCode = 1
