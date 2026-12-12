// probe-engine-close —— 同进程多引擎：关一个不许动另一个的库；换全局目录不许搬别人的数据。
//
// 背景（P12）：
//   1) meow 的 closeAllDbs() 是进程级的，它关的是 dbCache 里所有工作区的库。DSH 每个会话
//      一个插件实例，谁先收摊谁就把别人的连接关了。
//   2) switchHomeDir() 会把整份全局目录 rename/copy 到新位置。它被 apply 与 settings 变更
//      顺手调用，于是「CLI 传 --home-dir / 探针传临时 home」会把用户真正的全局记忆目录
//      **搬走**（同盘 rename 时旧目录直接消失）。选目录不该有搬数据这种副作用。
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { root } from './_root.mjs'

const at = (p) => pathToFileURL(join(root, p)).href
const { createMacroEngine } = await import(at('lib/core/engine.js'))
const Meow = await import(at('vendor/meow-memory/lib/index.js'))

let pass = 0
const fails = []
const check = (name, ok, detail = '') => {
  if (ok) { pass += 1; console.log(`PASS ${name}`) }
  else { fails.push(name); console.log(`FAIL ${name}${detail ? '  ' + detail : ''}`) }
}

const base = mkdtempSync(join(process.env.TEMP || process.env.TMP || '.', 'probe-engine-close-'))
const keepEnv = process.env.MEOW_MEMORY_HOME
// 指向临时 home，避免探针去数/碰用户真正的全局目录（--home-dir 会触发一次「旧目录还有 N 项」）
const homeSrc = join(base, 'home-src')
process.env.MEOW_MEMORY_HOME = homeSrc

const wsA = join(base, 'ws-a')
const wsB = join(base, 'ws-b')
const mk = (ws, tag, homeDir) => createMacroEngine({
  dataDir: join(base, 'data-' + tag),
  homeDir: homeDir ?? join(base, 'home'),
  projectDir: '.dsh-meow',
  serve: 'off',
  trust: 'always',
  withNebula: false,
  meow: { autoMigrate: false },
})

const a = await mk(wsA, 'a')
const b = await mk(wsB, 'b')
const execB = { cwd: wsB, agentId: 'p12', sessionId: 's' }

const wrote = await b.call('memory_remember', {
  content: 'P12 判据：B 引擎写的这一条，关掉 A 之后必须还在。',
  project: '探针',
  keywords: ['p12'],
  importance: 2,
  level: 'fact',
}, execB)
check('P12-A0 B 能写入', wrote && wrote.text.length > 0)

const before = Meow.getDb(wsB, '.dsh-meow')
await a.close()
check('P12-A1 关掉 A 不换掉 B 的库句柄', Meow.getDb(wsB, '.dsh-meow') === before,
  'closeAllDbs() 把整个进程的库都关了')

const found = await b.call('memory_search', { query: 'P12 判据', level: 'fact', k: 5, content_max: 0 }, execB)
check('P12-A2 关掉 A 之后 B 仍能检索到自己那条', found.text.includes('P12 判据'), found.text.slice(0, 80))

let doubleClose = false
try { await a.close() } catch { doubleClose = true }
check('P12-A3 重复 close 不抛错', doubleClose === false)

await b.close()
check('P12-A4 最后一个引擎关掉时库真的收了', Meow.getDb(wsB, '.dsh-meow') !== before,
  '引用计数归零后仍留着句柄')
try { Meow.closeAllDbs() } catch {}

// ── 换全局目录：选目录不等于搬数据 ────────────────────────────────────────────
const dst = join(base, 'home-dst')
mkdirSync(homeSrc, { recursive: true })
writeFileSync(join(homeSrc, 'marker.txt'), 'keep me')
const c = await mk(wsA, 'c', homeSrc)
const d = await mk(wsB, 'd', dst)
check('P12-H1 换 home 之后旧目录还在', existsSync(join(homeSrc, 'marker.txt')),
  'switchHomeDir() 把旧目录 rename/copy 走了，用户原来的全局记忆被搬走')
check('P12-H2 新目录建出来了但不是「搬家」', existsSync(dst) && !existsSync(join(dst, 'marker.txt')))
check('P12-H3 显式切换仍走 switchHomeDir（唯一允许搬数据的入口）',
  /const sw = switchHomeDir\(target\)/.test(readFileSync(join(root, 'vendor', 'meow-memory', 'lib', 'index.js'), 'utf8')))
await c.close()
await d.close()

if (keepEnv === undefined) delete process.env.MEOW_MEMORY_HOME
else process.env.MEOW_MEMORY_HOME = keepEnv
try { rmSync(base, { recursive: true, force: true, maxRetries: 5 }) } catch {}

console.log(`\nprobe-engine-close: ${pass} 通过 / ${fails.length} 失败`)
if (fails.length) process.exitCode = 1
