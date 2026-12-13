import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

// [local-patch 2026-12-13 P145] 项目全景不许对别人的 private 项目说「库里一条都没有」。
const home = mkdtempSync(join(tmpdir(), 'p145e-home-'))
process.env.DSH_HOME = home
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const ws = mkdtempSync(join(tmpdir(), 'p145e-ws-'))
const ws2 = mkdtempSync(join(tmpdir(), 'p145e-open-'))
const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
await eng.trust(ws2)
const A = { cwd: ws, agentId: 'A', sessionId: 'p145e-a' }
const B = { cwd: ws, agentId: 'B', sessionId: 'p145e-b' }
const C = { cwd: ws2, agentId: 'C', sessionId: 'p145e-c' }
const text = (r) => String(r?.text ?? r ?? '')

await eng.call('memory_remember', {
  content: 'P145e 甲：A 的私有项目记忆', project: 'secret145e', importance: 3, keywords: ['p145e'], scope: 'private',
}, A)
await eng.call('memory_remember', {
  content: 'P145e 乙：B 自己的项目记忆', project: 'open145e', importance: 2, keywords: ['p145e'], scope: 'workspace',
}, B)
const goneId = text(await eng.call('memory_remember', {
  content: 'P145e 丙：B 的归档项目记忆', project: 'gone145e', importance: 2, keywords: ['p145e'],
}, B)).match(/id=([0-9a-z-]+)/i)?.[1] ?? ''
await eng.call('memory_update', { id: goneId, status: 'archived' }, B)
await eng.call('memory_remember', {
  content: 'P145e 丁：一个没有 private 的工作区', project: 'plain145e', importance: 2, keywords: ['p145e'], scope: 'workspace',
}, C)

const results = []
const ok = (cond, name, extra = '') => results.push({ ok: Boolean(cond), name, extra })

const bSecret = text(await eng.call('memory_project', { project: 'secret145e' }, B))
ok(bSecret.includes('一条都对不上'), 'P145a 牌子还在：说名字没对上', bSecret.slice(0, 160))
ok(bSecret.includes('只按你看得见的部分算'), 'P145b 必须限定成「你看得见的部分」', bSecret.slice(0, 220))
ok(bSecret.includes('不是「库里确实没有这个名字」'), 'P145c 不许把它读成库里确实没有', bSecret.slice(0, 240))
ok(!bSecret.includes('库里现在一个项目名都还没有'), 'P145d 不许说库里一个项目名都没有', bSecret.slice(0, 240))

const bNone = text(await eng.call('memory_project', { project: 'nosuch145e' }, B))
ok(bNone.includes('只按你看得见的部分算'), 'P145e 不存在的名字也按范围说', bNone.slice(0, 260))
ok(!bNone.includes('库里现在一个项目名都还没有'), 'P145f 同样不许冒充全库为空', bNone.slice(0, 260))

const bGone = text(await eng.call('memory_project', { project: 'gone145e' }, B))
ok(bGone.includes('你看不见它的条目'), 'P145g 名字对得上但没有 active：说清是看不见，不是没有', bGone.slice(0, 240))
ok(!bGone.includes('这次是真没有'), 'P145h 不许下「真没有」的结论', bGone.slice(0, 240))

const aSecret = text(await eng.call('memory_project', { project: 'secret145e' }, A))
ok(!aSecret.includes('只按你看得见的部分算'), 'P145i 自己看得见时不多这句限定', aSecret.slice(0, 160))
ok(!aSecret.includes('一条都对不上'), 'P145j 自己视角照旧能看见这个项目', aSecret.slice(0, 160))

const aNone = text(await eng.call('memory_project', { project: 'nosuch145e' }, A))
ok(!aNone.includes('只按你看得见的部分算') && aNone.includes('一条都对不上'), 'P145k 没有东西被藏时照旧直说（正对照）', aNone.slice(0, 200))

const cNone = text(await eng.call('memory_project', { project: 'missing145e' }, C))
ok(cNone.includes('库里现有的项目名：') && !cNone.includes('只按你看得见的部分算'), 'P145l 没 private 的工作区不下限定（正对照）', cNone.slice(0, 200))

const bOpen = text(await eng.call('memory_project', { project: 'open145e' }, B))
ok(!bOpen.includes('一条都对不上') && !bOpen.includes('只按你看得见的部分算'), 'P145m 自己的项目照旧，不多话', bOpen.slice(0, 160))

let bad = 0
for (const one of results) {
  if (one.ok) console.log(`PASS ${one.name}`)
  else {
    bad += 1
    console.log(`FAIL ${one.name}  ${one.extra}`)
  }
}
console.log(bad === 0 ? `ALL PASS — ${results.length} passed` : `FAILURES: ${bad}`)
process.exit(bad === 0 ? 0 : 1)
