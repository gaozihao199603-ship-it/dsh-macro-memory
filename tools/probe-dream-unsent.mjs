/**
 * 探针：dream 的「下一组没送出去」要留着补送（P151 · issue #2 B2）
 *
 * 旧写法先 advanceDreamLease（group_idx + 1）再 safeSteer：steer 失败 / 拿不到 steer 时
 * 那一组什么都没送，租约却已经往前走了；等租约过期 recoverInterruptedDream 会封存并清计划，
 * 这一组的材料永远没进过模型。现在失败就记 dreamunsent，下一拍补送同一组，送成才删标记。
 *
 * 用法：node tools/probe-dream-unsent.mjs
 */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const Meow = await import(pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href)

let pass = 0
let fail = 0
const ok = (cond, name, extra = '') => {
  if (cond) {
    pass += 1
    console.log(`PASS  ${name}${extra ? `  ${extra}` : ''}`)
  } else {
    fail += 1
    console.log(`FAIL  ${name}${extra ? `  ${extra}` : ''}`)
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'p151-dream-unsent-'))
const ws = join(tmp, 'ws')
mkdirSync(join(ws, '.dsh-meow'), { recursive: true })
const dir = '.dsh-meow'
const sid = 'sess-p151-unsent'
const rounds = [
  { kind: 'project-summary', projects: ['甲项目'] },
  { kind: 'project-summary', projects: ['乙项目'] },
  { kind: 'project-summary', projects: ['丙项目'] },
]

const db = Meow.getDb(ws, dir)
db.claimDream(sid, 'owner-probe', Date.now(), 60000)
db.setDreamMeta(`dreamplan:${sid}`, JSON.stringify(rounds))

const textOf = (m) => {
  if (typeof m === 'string') return m
  const c = m?.content
  if (Array.isArray(c)) return c.map((x) => (typeof x === 'string' ? x : String(x?.text ?? ''))).join('\n')
  return String(m ?? '')
}
const sent = []
const failing = { session: { header: { id: sid, cwd: ws } }, steer() { throw new Error('probe: steer down') } }
const working = { session: { header: { id: sid, cwd: ws } }, steer(msg) { sent.push(msg) } }

Meow.advanceDream(failing, dir)
const lease1 = db.getDreamLease(sid)
ok(lease1.group_idx === 1, 'D1 推进先落租约（at-most-once 的原有语义不变）', `group_idx=${lease1.group_idx}`)
ok(String(db.getDreamMeta(`dreamunsent:${sid}`) ?? '') === 'g1', 'D2 没送出去的那一组被记成 dreamunsent（带 g 前缀，绕开 dream_meta 的数字亲和）', String(db.getDreamMeta(`dreamunsent:${sid}`) ?? ''))

Meow.advanceDream(working, dir)
ok(sent.length === 1 && textOf(sent[0]).includes('[meow-dream-group 2/3'), 'D3 下一拍补送的是同一组（2/3），不是跳过去', textOf(sent[0]).slice(0, 60))
ok(db.getDreamMeta(`dreamunsent:${sid}`) === undefined, 'D4 送成了就删标记')
ok(db.getDreamLease(sid).group_idx === 1, 'D5 补送不重复推进租约', `group_idx=${db.getDreamLease(sid).group_idx}`)

Meow.advanceDream(working, dir)
ok(sent.length === 2 && textOf(sent[1]).includes('[meow-dream-group 3/3'), 'D6 补送之后再正常推进到 3/3', textOf(sent[1]).slice(0, 60))

// 释放时清标记：造一个未送出的窗口，再 release
const sid2 = 'sess-p151-release'
db.claimDream(sid2, 'owner-probe-2', Date.now(), 60000)
db.setDreamMeta(`dreamplan:${sid2}`, JSON.stringify(rounds))
const failing2 = { session: { header: { id: sid2, cwd: ws } }, steer() { throw new Error('probe: down again') } }
Meow.advanceDream(failing2, dir)
ok(String(db.getDreamMeta(`dreamunsent:${sid2}`) ?? '') === 'g1', 'D7 第二个窗口也记下未送出的组')
db.releaseDream(sid2)
ok(db.getDreamMeta(`dreamunsent:${sid2}`) === undefined, 'D8 releaseDream 清掉标记，不会跨窗口误补送')

db.close?.()
try { rmSync(tmp, { recursive: true, force: true }) } catch {}
console.log(`\n${fail === 0 ? 'ALL PASS' : `${fail} FAILURE(S)`} (${pass} passed)`)
process.exit(fail === 0 ? 0 : 1)
