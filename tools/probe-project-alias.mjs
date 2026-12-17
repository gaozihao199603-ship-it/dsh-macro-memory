import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

// [local-patch 2026-12-13 P146] 别名表是工作区级的：谁写的要留一笔，旧名你看不见时要说清
// 它会改到别人的行上——以前两样都不说，B 写一条别名，A 的行会被改名且回执看不出出处。
const home = mkdtempSync(join(tmpdir(), 'p146-alias-home-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const { projectVariantKey, projectRegistryPath } = await import(pathToFileURL(at('lib', 'macro', 'project-registry.js')).href)
const Meow = await import(pathToFileURL(at('vendor', 'meow-memory', 'lib', 'index.js')).href)
const ws = mkdtempSync(join(tmpdir(), 'p146-alias-ws-'))
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const A = { cwd: ws, agentId: 'A', sessionId: 'p146-a' }
const B = { cwd: ws, agentId: 'B', sessionId: 'p146-b' }
const text = (r) => String(r?.text ?? r ?? '')

await eng.call('memory_remember', {
  content: 'P146 甲：A 的私有项目记忆，名字只有 A 看得见', project: 'secret146b', importance: 3, keywords: ['p146'], scope: 'private',
}, A)
await eng.call('memory_remember', {
  content: 'P146 乙：B 自己的项目记忆，B 看得见', project: 'own146b', importance: 2, keywords: ['p146'], scope: 'workspace',
}, B)
await eng.call('memory_remember', {
  content: 'P146 丙：给旧格式别名准备的一条记忆', project: 'legacy146b', importance: 2, keywords: ['p146'], scope: 'workspace',
}, A)

const LEVELS = ['fact', 'lesson', 'topic', 'project', 'soul', 'user', 'rules']
const projectOf = (mark) => {
  const db = Meow.getDb(ws, '.dsh-meow')
  for (const level of LEVELS) {
    const row = db.db.prepare(`SELECT project FROM ${level} WHERE content LIKE ?`).get(`%${mark}%`)
    if (row) return String(row.project ?? '')
  }
  return ''
}

const results = []
const ok = (cond, name, extra = '') => results.push({ ok: Boolean(cond), name, extra })

// B 看不见 secret146b（A 的 private）：写别名时要说明它会改到看不见的行，且条目记下 by:B。
const bWrite = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'secret146b', to: 'stolen146b' }], apply: true,
}, B))
ok(bWrite.includes('在你可见范围里一条记忆都没有'), 'P146a 旧名看不见时要明说', bWrite.slice(0, 320))
ok(bWrite.includes('别名表是工作区级的'), 'P146b 说清别名是工作区级、会影响别人', bWrite.slice(0, 360))

const regPath = projectRegistryPath({ workspace: ws, dir: '.dsh-meow' })
const reg = JSON.parse(readFileSync(regPath, 'utf8'))
const key = projectVariantKey('secret146b')
ok(reg?.aliases?.[key]?.by === 'B', 'P146c 别名条目记下是谁写的', JSON.stringify(reg?.aliases?.[key] ?? null))
ok(projectOf('P146 甲') === 'secret146b', 'P146d B 的 apply 不动看不见的行', projectOf('P146 甲'))

// A 跑同一张别名表：行被改名，回执必须点出这是 B 写的别名。
const aApply = text(await eng.call('memory_admin', { action: 'projects', apply: true }, A))
ok(aApply.includes('这条别名是 B 写的'), 'P146e 改到别人写的别名时要署上作者', aApply.slice(0, 400))
ok(projectOf('P146 甲') === 'stolen146b', 'P146f A 的行才被改名', projectOf('P146 甲'))

// 正对照：B 给自己的可见项目写别名，不该出现「看不见」那句。
const bOwn = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'own146b', to: 'own146c' }], apply: true,
}, B))
ok(!bOwn.includes('在你可见范围里一条记忆都没有'), 'P146g 看得见的旧名不许多话', bOwn.slice(0, 260))
ok(JSON.parse(readFileSync(regPath, 'utf8'))?.aliases?.[projectVariantKey('own146b')]?.by === 'B', 'P146h 正对照条目也记作者')

// 老格式条目（没有 by）：不许假称是谁写的。
const legacy = JSON.parse(readFileSync(regPath, 'utf8'))
legacy.aliases[projectVariantKey('legacy146b')] = { canonical: 'legacy146c', source: 'manual', updatedAt: 1 }
writeFileSync(regPath, `${JSON.stringify(legacy, null, 2)}\n`)
const aLegacy = text(await eng.call('memory_admin', { action: 'projects', apply: true }, A))
ok(projectOf('P146 丙') === 'legacy146c', 'P146i 老格式别名照旧生效', projectOf('P146 丙'))
ok(!aLegacy.includes('这条别名是'), 'P146j 没有 by 时不假称作者', aLegacy.slice(0, 320))

// [local-patch 2026-12-13 P147] 同一个旧名给了两个目标：后一条会静默盖掉前一条。
await eng.call('memory_remember', {
  content: 'P147 甲：同一旧名给两个目标时要说明哪一条生效', project: 'dup147', importance: 2, keywords: ['p147'], scope: 'workspace',
}, A)
const dup = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'dup147', to: 'dupA147' }, { from: 'dup147', to: 'dupB147' }], apply: false,
}, A))
ok(dup.includes('被盖住了'), 'P147a 后一条盖掉前一条要说清', dup.slice(0, 420))
ok(dup.includes('dupA147') && dup.includes('dupB147'), 'P147b 被盖掉的目标与生效的目标都要点名', dup.slice(0, 420))
const dupSame = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'dup147', to: 'dupA147' }, { from: 'dup147', to: 'dupA147' }], apply: false,
}, A))
ok(dupSame.includes('合并成一条'), 'P147c 同一条给两次要说合并', dupSame.slice(0, 320))
ok(!dupSame.includes('被盖住了'), 'P147d 目标相同不许多说「被盖住」', dupSame.slice(0, 320))
const single = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'dup147', to: 'dupC147' }], apply: false,
}, A))
ok(!single.includes('被盖住了') && !single.includes('合并成一条'), 'P147e 单条别名不多话', single.slice(0, 260))

// [local-patch 2026-12-13 P148] aliases 不是数组时，以前被摊成 []，整份输入静默丢掉。
const shape = text(await eng.call('memory_admin', {
  action: 'projects', aliases: 'dup147', apply: false,
}, A))
ok(shape.includes('形状不对') && shape.includes('一条都没看'), 'P148a 别名不是数组时要说清被丢掉', shape.slice(0, 360))
ok(shape.includes('aliases 要一个数组'), 'P148b 要点名正确的形状', shape.slice(0, 360))

// [local-patch 2026-12-18 P545] 项目名修的库和别名表都必须留在当前工作区；联接不能把计划读取或别名写入带出去。
const outside545 = mkdtempSync(join(tmpdir(), 'p545-outside-'))
await eng.trust(outside545)
await eng.call('memory_remember', {
  content: 'P545 外部工作区的项目锚点', project: 'victim545', importance: 2, keywords: ['p545'], scope: 'workspace',
}, { cwd: outside545, agentId: 'A', sessionId: 'p545-outside' })
const linked545 = mkdtempSync(join(tmpdir(), 'p545-linked-'))
symlinkSync(join(outside545, '.dsh-meow'), join(linked545, '.dsh-meow'), 'junction')
await eng.trust(linked545)
const actor545 = { cwd: linked545, agentId: 'A', sessionId: 'p545-link' }
const plan545 = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'victim545', to: 'renamed545' }], apply: false,
}, actor545))
ok(!plan545.includes('victim545') && /符号链接|目录联接/.test(plan545), 'P545a 联接工作区的修复计划不许读出外部项目名', plan545.slice(0, 460))

const outsideReg545 = join(outside545, '.dsh-meow', 'project-aliases.json')
const before545 = existsSync(outsideReg545)
const write545 = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'ghost545', to: 'target545' }], apply: true,
}, actor545))
const after545 = existsSync(outsideReg545)
ok(!before545 && !after545 && /符号链接|目录联接/.test(write545) && !write545.includes('别名表已更新'), 'P545b 联接工作区只登记别名也不许写外部注册表', write545.slice(0, 460))

const normal545 = mkdtempSync(join(tmpdir(), 'p545-normal-'))
await eng.trust(normal545)
await eng.call('memory_remember', {
  content: 'P545 正对照：普通工作区的项目记忆', project: 'own545', importance: 2, keywords: ['p545'], scope: 'workspace',
}, { cwd: normal545, agentId: 'A', sessionId: 'p545-normal' })
const normalText545 = text(await eng.call('memory_admin', {
  action: 'projects', aliases: [{ from: 'ghost545', to: 'target545' }], apply: true,
}, { cwd: normal545, agentId: 'A', sessionId: 'p545-normal-write' }))
const normalReg545 = JSON.parse(readFileSync(projectRegistryPath({ workspace: normal545, dir: '.dsh-meow' }), 'utf8'))
ok(normalText545.includes('别名表已更新') && normalReg545?.aliases?.[projectVariantKey('ghost545')]?.canonical === 'target545', 'P545c 正对照：普通工作区仍可登记别名', normalText545.slice(0, 360))

const failed = results.filter((one) => !one.ok)
for (const one of results) {
  const mark = one.ok ? 'PASS' : 'FAIL'
  console.log(`${mark} ${one.name}${one.ok || one.extra === '' ? '' : `  <-- ${one.extra}`}`)
}
if (failed.length > 0) {
  console.log(`\nFAILURES: ${failed.length}`)
  process.exit(1)
}
console.log(`\nALL PASS — ${results.length} passed`)
