import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { at } from './_root.mjs'

// [local-patch 2026-12-13 P143] 被别人拒掉的 memory_update 不许留下任何铺垫：
// 不留底、不改 last_editor、不挂「改之前那一版留底了」。
const home = mkdtempSync(join(tmpdir(), 'p143-home-'))
process.env.DSH_HOME = home
const ws = mkdtempSync(join(tmpdir(), 'p143-ws-'))
const { createMacroEngine } = await import(pathToFileURL(at('lib', 'core', 'engine.js')).href)
const Meow = await import(pathToFileURL(at('vendor', 'meow-memory', 'lib', 'index.js')).href)

const eng = await createMacroEngine({ homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
await eng.trust(ws)
const A = { cwd: ws, agentId: 'A', sessionId: 'p143-a' }
const B = { cwd: ws, agentId: 'B', sessionId: 'p143-b' }
const text = (r) => String(r?.text ?? r ?? '')
const idOf = (r) => (/id=([0-9a-z-]+)/i.exec(text(r)) ?? [])[1] ?? ''
const db = Meow.getDb(ws, '.dsh-meow')
const revs = (id) => {
  try {
    return db.db.prepare('SELECT count(*) AS n FROM memory_revisions WHERE memory_id LIKE ?').get(`${id}%`)?.n ?? -1
  } catch {
    return -1
  }
}
const editor = (id) => {
  try {
    return String(db.db.prepare('SELECT last_editor FROM mem_owner WHERE id LIKE ?').get(`${id}%`)?.last_editor ?? '')
  } catch {
    return 'ERR'
  }
}
const results = []
const ok = (cond, name, extra = '') => results.push({ ok: Boolean(cond), name, extra })

const priv = idOf(await eng.call('memory_remember', {
  content: 'P143 甲：私密正文只该由写它的人改',
  project: 'p143', importance: 3, keywords: ['p143'], scope: 'private',
}, A))
ok(priv !== '', 'P143 前置：private 条目写得进库', priv)
ok(revs(priv) === 0 && editor(priv) === 'A', 'P143 前置：刚写进来时没有留底、编辑人是 A', `revs=${revs(priv)} editor=${editor(priv)}`)

const refused = text(await eng.call('memory_update', { id: priv, content: 'B 想整段换掉' }, B))
ok(refused.includes('private'), 'P143a 整段替换被拒时点明是别人的 private', refused.slice(0, 80))
ok(!refused.includes('留底'), 'P143b 被拒的更新不许说「留底了」', refused.slice(-80))
ok(!refused.includes('restore:1'), 'P143c 被拒的更新不许教人 restore:1', refused.slice(-80))
ok(revs(priv) === 0, 'P143d 被拒之后版本表里不该多出一行', `revs=${revs(priv)}`)
ok(editor(priv) === 'A', 'P143e 被拒之后 last_editor 仍是 A', `editor=${editor(priv)}`)

const patchRefused = text(await eng.call('memory_update', { id: priv, patch: [{ find: '私密', replace: '公开' }] }, B))
ok(patchRefused.includes('private') && patchRefused.includes('这次没改'), 'P143f 按句改同样被拒并说清没改', patchRefused.slice(0, 100))
ok(revs(priv) === 0 && editor(priv) === 'A', 'P143g 按句改被拒也不留底、不改归属', `revs=${revs(priv)} editor=${editor(priv)}`)

const own = text(await eng.call('memory_update', { id: priv, content: 'P143 甲：A 自己改过的正文' }, A))
ok(own.includes('已更新') && own.includes('留底了'), 'P143h 自己改自己时照旧留底并说出来', own.slice(0, 100))
ok(revs(priv) === 1 && editor(priv) === 'A', 'P143i 自己改完真的多了一版、编辑人还是 A', `revs=${revs(priv)} editor=${editor(priv)}`)

const shared = idOf(await eng.call('memory_remember', {
  content: 'P143 乙：共享条目谁都能改',
  project: 'p143', importance: 2, keywords: ['p143'], scope: 'workspace',
}, A))
const sharedEdit = text(await eng.call('memory_update', { id: shared, content: 'P143 乙：B 也能改共享条目' }, B))
ok(sharedEdit.includes('已更新'), 'P143j 共享条目别人照样改得动（正对照）', sharedEdit.slice(0, 80))
ok(editor(shared) === 'B', 'P143k 共享条目改完 last_editor 记成 B', `editor=${editor(shared)}`)

const scopeOf = (id) => db.db.prepare('SELECT scope FROM mem_owner WHERE id = ?').get(id)?.scope ?? ''
const oldP410 = idOf(await eng.call('memory_remember', {
  content: '版本 1.0.0：P410 旧版本正文',
  project: 'p410', importance: 2, keywords: ['p410'], scope: 'workspace',
}, A))
const updP410 = text(await eng.call('memory_update', {
  id: oldP410, content: '版本 1.1.0：P410 新版本正文', scope: 'private',
}, A))
const newP410 = db.db.prepare('SELECT id FROM fact WHERE content = ?').get('版本 1.1.0：P410 新版本正文')?.id ?? ''
ok(oldP410 !== '' && newP410 !== '' && newP410 !== oldP410 && updP410.includes('版本并存'), 'P410a 版本号变化确实另存新条（正对照）', updP410.slice(0, 140))
ok(scopeOf(newP410) === 'private', 'P410b scope=private 记在新版本上', `new=${newP410.slice(0, 8)} scope=${scopeOf(newP410) || '(无)'}`)
ok(scopeOf(oldP410) === 'workspace', 'P410c 没被覆盖的旧条保持原可见范围', `old=${oldP410.slice(0, 8)} scope=${scopeOf(oldP410) || '(无)'}`)
const readNewByB = text(await eng.call('memory_read', { id: newP410, neighbors: 0 }, B))
ok(!readNewByB.includes('P410 新版本正文'), 'P410d 新版本设 private 后别的 agent 读不到正文', readNewByB.slice(0, 100))

const rowContent = (id) => db.db.prepare('SELECT content FROM fact WHERE id = ?').get(id)?.content ?? ''
const upd411a = text(await eng.call('memory_update', {
  id: priv, content: 'P143 甲：P411 带同一个 private 再改一次', scope: 'private',
}, A))
ok(upd411a.includes('已更新') && rowContent(priv).includes('P411'), 'P411a 同 scope 的正文更新不该被“已经是 private”挡回', upd411a.slice(0, 120))
const upd411b = text(await eng.call('memory_update', {
  id: shared, content: 'P143 乙：P411 带同一个 workspace 再改一次', scope: 'workspace',
}, B))
ok(upd411b.includes('已更新') && rowContent(shared).includes('P411'), 'P411b 共享条目带同一个 workspace 也不该以“别人的边界”拒掉正文更新', upd411b.slice(0, 120))
const sameOnly = text(await eng.call('memory_update', { id: priv, scope: 'private' }, A))
ok(sameOnly.includes('已经是 private') && sameOnly.includes('没有动'), 'P411c 只改同一个 scope 仍说清“已经是 private、没动”（正对照）', sameOnly.slice(0, 100))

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
