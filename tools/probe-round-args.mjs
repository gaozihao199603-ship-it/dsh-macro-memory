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

const home = mkdtempSync(join(tmpdir(), 'probe-round-'))
const ws = mkdtempSync(join(tmpdir(), 'probe-round-ws-'))
const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ dataDir: join(home, 'data'), homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const exec = { cwd: ws, agentId: 'tester', sessionId: 's1' }
const kw = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8']
await eng.call('memory_remember', { content: '轮换夹具：季度预算表放在共享盘', project: '圆', keywords: kw, importance: 2 }, exec)
const run = (args) => eng.call('memory_search', { query: '预算', ...args }, exec).then((r) => String(r?.text ?? ''))

const frac = await run({ k: 1.7 })
ok(frac.includes('只能是整数条数') && frac.includes('零头不算'), 'R1 k 给小数要说清按几条算', frac.split('\n')[1])
ok(!frac.includes('不是数字'), 'R1b 小数不许说成「不是数字」', frac.split('\n')[1])

const cm = await run({ content_max: 120.5 })
ok(cm.includes('只能是整数字数') && cm.includes('零头不算'), 'R2 content_max 给小数要说清按多少字算', cm.split('\n')[1])

const clean = await run({ k: 2, content_max: 200 })
ok(!clean.includes('零头不算'), 'R3 整数参数不多话（正对照）', clean.split('\n')[1])

// ── P113 只给空白正文时，回执不许说「只给了 id」 ──
const madeKw = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8']
const madeOne = await eng.call('memory_remember', { content: '癸项目 备用钥匙在前台', project: '癸', keywords: madeKw, importance: 2 }, exec)
const oneId = String(madeOne?.text ?? '').match(/id=([0-9a-z-]+)/i)?.[1] ?? ''
const upd = (args) => eng.call('memory_update', { id: oneId, ...args }, exec).then((r) => String(r?.text ?? ''))
const blank = await upd({ content: '   ' })
ok(blank.includes('只有空白') && !blank.includes('只给了 id'), 'R4 只给空白正文要说清「只有空白」', blank.split('\n')[0])
const empty = await upd({ content: '' })
ok(empty.includes('只有空白') && !empty.includes('只给了 id'), 'R5 空串同样说清，不许说只给了 id', empty.split('\n')[0])
const real = await upd({ status: 'archived' })
ok(real.includes('已更新') && !real.includes('只有空白'), 'R6 改状态照旧成功（正对照）', real.split('\n')[0])

// ── P117 数组形态的过滤参数不许被静默忽略 ──
const arrLevel = await run({ level: ['lesson'], expand: false })
ok(!arrLevel.includes('轮换夹具') && arrLevel.includes('只在 lesson 层'), 'R7 level 给数组要真的只查那一层', arrLevel.split('\n')[0])
ok(arrLevel.includes('数组') && arrLevel.includes('lesson'), 'R7b 并且说清「你是数组、按逗号串处理」', arrLevel.split('\n').slice(-2)[0])

const emptyLevel = await run({ level: [], expand: false })
ok(emptyLevel.includes('空数组') && emptyLevel.includes('轮换夹具'), 'R8 level 给空数组要说是「按没给算」', emptyLevel.split('\n').slice(-2)[0])

const arrProject = await run({ project: ['圆'], expand: false })
ok(arrProject.includes('轮换夹具') && arrProject.includes('按里面的「圆」'), 'R9 project 给单元素数组按那个项目查', arrProject.split('\n')[0])
const twoProjects = await run({ project: ['圆', '方'], expand: false }).catch((err) => 'THROW ' + err.message)
ok(twoProjects.startsWith('THROW') && twoProjects.includes('只认一个项目名'), 'R9b project 给多个要报错，不许悄悄挑一个', twoProjects.slice(0, 80))

const listArr = await eng.call('memory_search', { query: '', mode: 'list', level: ['fact'], k: 5 }, exec).then((r) => String(r?.text ?? ''))
ok(listArr.includes('level=fact') && listArr.includes('数组'), 'R10 mode=list 也认数组形态的 level', listArr.split('\n')[0])

eng.close()
try { rmSync(home, { recursive: true, force: true }) } catch {}
try { rmSync(ws, { recursive: true, force: true }) } catch {}
console.log(fails.length === 0 ? 'ALL PASS' : 'FAILURES: ' + fails.length)
if (fails.length !== 0) process.exitCode = 1
