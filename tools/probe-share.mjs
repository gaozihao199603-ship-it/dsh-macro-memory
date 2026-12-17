/**
 * 验收：归属账（PLAN-UNIVERSAL §4.1 / P1-2 / 判据 U6）。
 *
 * 检的是「几个 agent 共用一个库时，还分得清谁写的」：
 *   S1 A 写的条目，B 搜到时带 `[agent:A]`
 *   S2 自己搜到自己带 `[self]`
 *   S3 B 改 A 的条目：owner 不动，只换 last_editor（改内容≠改主人）
 *   S4 没有归属记录的老条目**不加标签**（不写「未知」那种假话）
 *   S5 scope 默认：人格/用户 → private，规矩/事实 → workspace；显式 global 标 `[global]`
 *   S6 标签只印在行首 id 上，正文里同形的 8 位串不被误标
 *   S7 归属账打不开时记忆照旧能写（归属是增强，不是前置条件）
 *   S8 别人的 private：检索里一条都看不见（连候选池都不进，不占 k）
 *   S9 别人的 private：直读被拒，且说的是「不给你看」不是「查不到」
 *   S10 自己写的 private：搜得到也读得到（隔离不是自己关自己）
 *   S11 owner 为空的 private 不误挡（0.9 之前的老条目一挡就是整库消失）
 *
 * 全部在临时目录里做，不碰真实库。
 * 用法：node tools/probe-share.mjs
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'
// [0.28.1] 指针只许写临时 DSH_HOME：见 tools/_home-pointer.mjs 文件头（12-02 生产指针被污染的教训）。
import { writeHomePointer } from './_home-pointer.mjs'

const mod = (p) => import(pathToFileURL(join(root, p)).href)

let pass = 0
let fail = 0
function check(name, cond, detail = '') {
  if (cond) {
    pass += 1
    console.log(`PASS  ${name}  ${detail}`)
  } else {
    fail += 1
    console.log(`FAIL  ${name}  ${detail}`)
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'macro-share-'))
const ws = join(tmp, 'ws')
const home = join(tmp, 'home')
const dataDir = join(tmp, 'data')
for (const d of [ws, home, dataDir]) mkdirSync(d, { recursive: true })

// 与 probe-core 同样的隔离：meow 的 switchHomeDir 会把全局目录指针写进 <DSH_HOME>/storages，
// 不隔离就等于改宿主的真实指针。先把指针写成「当前就是本支 home」，迁移不发生。
process.env.DSH_HOME = join(tmp, 'dsh-home')
mkdirSync(join(process.env.DSH_HOME, 'storages'), { recursive: true })
writeHomePointer(home)

const { createMacroEngine } = await mod('lib/core/engine.js')
const { createOwnerStore } = await mod('lib/core/owner.js')
const Meow = await mod('vendor/meow-memory/lib/index.js')

const eng = await createMacroEngine({ dataDir, homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })
const as = (agentId) => ({ cwd: ws, agentId })

// ── S1/S2 A 写 B 读 ────────────────────────────────────────────
const KEY = '归属账炮台词'
const wrote = await eng.call(
  'memory_remember',
  { content: '归属账：这条是 codex 写的，用来验证别的 agent 读到时能看见是谁写的。', level: 'fact', keywords: [KEY, '归属账'], importance: 2, project: 'share' },
  as('codex'),
)
const idA = wrote.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(wrote.text)?.[1] ?? ''
check('S0 codex 写入成功并拿到 id', idA !== '', idA)

const seenByB = await eng.call('memory_search', { query: KEY, k: 5 }, as('claude'))
check('S1 B 搜到 A 写的条目，行首带 [agent:codex]', seenByB.text.includes('[agent:codex]'), seenByB.text.split('\n').find((l) => l.includes('[agent:codex]')) ?? seenByB.text.slice(0, 160))

const seenByA = await eng.call('memory_search', { query: KEY, k: 5 }, as('codex'))
check('S2 自己搜到自己带 [self]', seenByA.text.includes('[self]'), seenByA.text.split('\n').find((l) => l.includes('[self]')) ?? seenByA.text.slice(0, 160))

// ── S3 update 不改主人 ────────────────────────────────────────
await eng.call('memory_update', { id: idA, content: '归属账：这条被 claude 改过一次，主人还是 codex。' }, as('claude'))
const db = Meow.getDb(ws, '.dsh-meow')
const store = createOwnerStore(db)
const row = store.ownersOf([idA]).get(idA)
check('S3 改内容后 owner 仍是 codex', row?.owner === 'codex', String(row?.owner))
check('S3 last_editor 换成 claude', row?.last_editor === 'claude', String(row?.last_editor))

// ── S5 scope 默认与显式 ──────────────────────────────────────
const soul = await eng.call('memory_remember', { content: '归属账：人格层的私事，默认该是 private。', level: 'soul', project: 'share', keywords: [KEY], importance: 2 }, as('codex'))
const idSoul = soul.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(soul.text)?.[1] ?? ''
const rules = await eng.call('memory_remember', { content: '归属账：规矩是工作区的，默认 workspace。', level: 'rules', project: 'share', keywords: [KEY], importance: 2 }, as('codex'))
const idRules = rules.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(rules.text)?.[1] ?? ''
const glob = await eng.call('memory_remember', { content: '归属账：这条显式声明给所有 agent 看。', level: 'fact', project: 'share', scope: 'global', keywords: [KEY], importance: 2 }, as('codex'))
const idGlob = glob.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(glob.text)?.[1] ?? ''

// ── S12 回执印的必须是完整 id（36 ms 窗口那次真 bug 的判据）────
// 只印前 8 位时，同一毫秒里连写的两条 id 前缀一模一样；探针再从回执里捞 id，
// 就会把两条当成同一条，owner 表互相覆盖——0.9.0 之前 Linux CI 上真发生过
// （probe-share S5 把 soul/rules 读成 global，probe-rrf Q4/Q6 同源）。
// docs/INTERNAL.md 9.292 记着这件事。这条判据盯住「回执够不够长」，
// 让人以后再想 `.slice(0, 8)` 时先被这里拦一次。
const fullId = /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(soul.text)?.[1] ?? ''
check('S12 回执印的是完整 id，不是 8 位前缀', fullId.includes('-') && fullId.length >= 16, fullId || '(回执里没找到 id=)')

// ── P22 前缀里的 % 与 _ 是字面字符，不许当通配符 ───────────────
store.record('w%ld-1', { owner: 'alice', scope: 'workspace' })
store.record('wXld-2', { owner: 'bob', scope: 'workspace' })
const ownLit = store.ownersOf(['w%ld-1'])
const ownFake = store.ownersOf(['w_ld-2'])
check('P22 带 % 的完整 id 只命中自己', ownLit.has('w%ld-1'), JSON.stringify([...ownLit.keys()]))
check('P22 库里没有 w_ld-2 就不许拿 wXld-2 顶上', ownFake.size === 0, JSON.stringify([...ownFake.keys()]))

const rows = store.ownersOf([idSoul, idRules, idGlob])
check('S5 soul 默认 private', rows.get(idSoul)?.scope === 'private', String(rows.get(idSoul)?.scope))
check('S5 rules 默认 workspace', rows.get(idRules)?.scope === 'workspace', String(rows.get(idRules)?.scope))
check('S5 显式 global 生效', rows.get(idGlob)?.scope === 'global', String(rows.get(idGlob)?.scope))
const globalSeen = await eng.call('memory_search', { query: '显式声明给所有 agent', k: 5 }, as('claude'))
check('S5 global 条目在别人那儿标 [global]', globalSeen.text.includes('[global]'), globalSeen.text.split('\n').find((l) => l.includes('[global]')) ?? globalSeen.text.slice(0, 160))

// ── S4 没有归属记录的老条目不乱标 ────────────────────────────
db.p('DELETE FROM mem_owner WHERE id = ?').run(idA)
const seenNoOwner = await eng.call('memory_search', { query: KEY, k: 5 }, as('claude'))
const lineA = seenNoOwner.text.split('\n').find((l) => l.includes(idA)) ?? ''
check('S4 删掉归属记录后那条不再有 agent 标签', lineA !== '' && !/\[agent:|\[self\]|\[global\]/.test(lineA), lineA.slice(0, 120))

// ── S6 正文里的 8 位串不被误标 ──────────────────────────────
const tricky = await eng.call(
  'memory_remember',
  { content: '归属账：正文里提到一个构建号 ab12cd34 和一个哈希 deadbeef，它们不是记忆 id。', level: 'fact', project: 'share', keywords: [KEY], importance: 1 },
  as('codex'),
)
const idTricky = tricky.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(tricky.text)?.[1] ?? ''
const trickySeen = await eng.call('memory_search', { query: '构建号 ab12cd34', k: 5 }, as('claude'))
const bodies = trickySeen.text.split('\n').filter((l) => l.includes('ab12cd34'))
check('S6 正文里的 ab12cd34 后面没有跟着标签', bodies.length > 0 && bodies.every((l) => !/ab12cd34`?\[/.test(l)), bodies[0]?.slice(0, 140) ?? '没找到')
check('S6 那条自己的行首 id 仍然带标签', trickySeen.text.includes('[agent:codex]'), trickySeen.text.split('\n').find((l) => l.includes('[agent:codex]'))?.slice(0, 120) ?? '')

// ── S8–S11 可见性：别人的 private 看不见 ────────────────────
// 这一组要在 S7 之前跑：S7 会把 mem_owner 整张表 DROP 掉。
const idOf = (r) => r.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(r.text)?.[1] ?? ''
const priv = await eng.call(
  'memory_remember',
  { content: '归属账：这条是 codex 的私事，别人不该看见（私有炮台词）。', level: 'fact', project: 'share', keywords: ['私有炮台词'], importance: 2, scope: 'private' },
  as('codex'),
)
const idPriv = idOf(priv)
check('S8 一条 private 写进去了', idPriv !== '', idPriv)

const privByB = await eng.call('memory_search', { query: '私有炮台词', k: 5 }, as('claude'))
check(
  'S8 别人搜不到这条 private（连候选都不占）',
  !privByB.text.includes(idPriv),
  privByB.text.split('\n').slice(0, 2).join(' | ').slice(0, 150),
)

const privBySelf = await eng.call('memory_search', { query: '私有炮台词', k: 5 }, as('codex'))
check(
  'S9 自己搜得到，并带 [self]',
  privBySelf.text.includes(idPriv) && privBySelf.text.includes('[self]'),
  privBySelf.text.split('\n').find((l) => l.includes(idPriv))?.slice(0, 130) ?? '',
)

const readByB = await eng.call('memory_read', { id: idPriv }, as('claude'))
check(
  'S9 别人直读被拒，且说的是「private 不给你看」不是「查不到」',
  /private 记忆|不给你看/.test(readByB.text) && !/在七层表里都查不到/.test(readByB.text),
  readByB.text.split('\n')[0]?.slice(0, 130) ?? '',
)

const readBySelf = await eng.call('memory_read', { id: idPriv }, as('codex'))
check(
  'S10 自己直读拿到正文（隔离不关自己）',
  readBySelf.text.includes('私有炮台词') && !/private 记忆|不给你看/.test(readBySelf.text),
  readBySelf.text.split('\n')[0]?.slice(0, 120) ?? '',
)

// S14：项目全景也是「读」，别人的 private 不能从这条侧门漏出去。
const privProject = await eng.call(
  'memory_remember',
  { content: '归属账：项目层的私事，别人也不该在项目全景里看见（项目私有炮台词）。', level: 'project', project: 'share', subcategory: 'overview', keywords: ['项目私有炮台词'], importance: 2, scope: 'private' },
  as('codex'),
)
const idPrivProject = idOf(privProject)
check('S14 一条 project 层 private 写进去了', idPrivProject !== '', idPrivProject)
const projectByB = await eng.call('memory_project', { project: 'share', budget: 0 }, as('claude'))
check(
  'S14 别人在项目全景里看不到这条 private',
  !projectByB.text.includes(idPrivProject) && !projectByB.text.includes('项目私有炮台词'),
  projectByB.text.split('\n').find((l) => l.includes('项目私有炮台词'))?.slice(0, 140) ?? projectByB.text.slice(0, 100),
)
const projectBySelf = await eng.call('memory_project', { project: 'share', budget: 0 }, as('codex'))
check(
  'S14 自己在项目全景里仍看得到（隔离不关自己）',
  projectBySelf.text.includes(idPrivProject) && projectBySelf.text.includes('项目私有炮台词'),
  projectBySelf.text.split('\n').find((l) => l.includes(idPrivProject))?.slice(0, 140) ?? projectBySelf.text.slice(0, 100),
)

// S15：why 直接查库拼来源，也要过 hidden；否则「解释来源」会变成看别人私事的后门。
const whyByB = await eng.call('memory_admin', { action: 'why', id: idPriv }, as('claude'))
check(
  'S15 别人的 private 在 why 里不出现正文，且明确说不给看',
  !whyByB.text.includes('私有炮台词') && /private|不给你看|不给看/.test(whyByB.text),
  whyByB.text.split('\n').slice(0, 2).join(' | ').slice(0, 160),
)
const whyBySelf = await eng.call('memory_admin', { action: 'why', id: idPriv }, as('codex'))
check(
  'S15 自己的 private 在 why 里仍能解释（隔离不关自己）',
  whyBySelf.text.includes('私有炮台词') && !/private 记忆|不给你看/.test(whyBySelf.text),
  whyBySelf.text.split('\n')[0]?.slice(0, 120) ?? '',
)

// owner 为空的 private：0.9 之前写的老条目没有归属记录，一挡就是「整库消失」。
db.p("INSERT OR REPLACE INTO mem_owner (id, owner, scope, visibility, level, last_editor, created_at, updated_at) VALUES (?, NULL, 'private', 'private', 'fact', NULL, ?, ?)")
  .run(idRules, Date.now(), Date.now())
const orphanSeen = await eng.call('memory_search', { query: '规矩是工作区的', k: 5 }, as('claude'))
check(
  'S11 owner 为空的 private 不误挡（老条目不该被藏）',
  orphanSeen.text.includes(idRules),
  orphanSeen.text.split('\n').find((l) => l.includes(idRules))?.slice(0, 120) ?? '',
)

// S24：DSH 桌面端没有 core 引擎那层 makeExec，工具入口必须自己把 hidden 挂上。
// 这里用真实临时库造出的 codex private 条目验证：claude 调工具时能拿到 hidden，
// codex 自己不会被自己的 private 挡住，workspace 条目也不会被误伤。
{
  let withVisibility = null
  try {
    ({ withVisibility } = await mod('lib/macro/visibility.js'))
  } catch {
    /* 模块不在时下面这条判据会红，不把 import 错误抛成整支探针崩掉 */
  }
  const seen = []
  if (typeof withVisibility === 'function') {
    const spy = withVisibility(
      {
        async execute(_args, exec) {
          seen.push(exec?.visibility?.hidden ?? null)
          return 'ok'
        },
      },
      () => '.dsh-meow',
    )
    await spy.execute({}, { agent: { id: 'claude', session: { header: { cwd: ws } } } })
    await spy.execute({}, { agent: { id: 'codex', session: { header: { cwd: ws } } } })
  }
  const forB = seen[0]
  const forA = seen[1]
  check(
    'S24 DSH 工具入口按 agent 挂上 hidden：别人的 private 进集合，自己的与 workspace 不进',
    forB instanceof Set &&
      forB.has(idPriv) &&
      forB.has(idPrivProject) &&
      !forB.has(idTricky) &&
      forA instanceof Set &&
      !forA.has(idPriv) &&
      !forA.has(idPrivProject),
    `module=${typeof withVisibility} claude=${forB ? forB.size : 'null'} codex=${forA ? forA.size : 'null'}`,
  )
}

// S25：DSH 的写入路径也要落 mem_owner；否则读侧算得再对，库里没有归属可算。
{
  let recordOwnerFor = null
  try {
    ({ recordOwnerFor } = await mod('lib/macro/visibility.js'))
  } catch {
    /* 同 S24：模块不在时让判据红，不让整支探针崩 */
  }
  const newId = `0mnew000-${'e'.repeat(26)}`
  if (typeof recordOwnerFor === 'function') {
    await recordOwnerFor(
      { agent: { id: 'claude', session: { header: { cwd: ws } } } },
      () => '.dsh-meow',
      { id: newId, level: 'fact', scope: 'private', visibility: 'private' },
    )
  }
  const got = store.ownersOf([newId]).get(newId)
  check(
    'S25 DSH 写入路径记归属：owner=claude、scope=private 落进 mem_owner',
    got?.owner === 'claude' && got?.scope === 'private',
    JSON.stringify(got ?? null),
  )
}

// S26：不只是 helper——真实 memory_remember 入口也要把 scope=private 落进 mem_owner。
{
  const { createRemember } = await mod('lib/macro/defs/remember.js')
  const id = `0mnew001-${'f'.repeat(26)}`
  const calls = []
  const flow = {
    async call(name, payload, exec) {
      calls.push({ name, payload, self: exec?.agent?.id })
      return { text: `已写入 memory_remember: id=${id}`, value: { id } }
    },
    async applyLinks() {
      return ''
    },
  }
  const def = createRemember({
    flow,
    config: { autoSupersede: 'off', consolidate: 'off', salienceHint: 'off' },
    meowDir: () => '.dsh-meow',
  })
  const out = await def.execute(
    { content: '私密写入链路', project: 't', keywords: ['a', 'b'], importance: 1, level: 'fact', scope: 'private' },
    { agent: { id: 'claude', session: { header: { cwd: ws } } } },
  )
  const got = store.ownersOf([id]).get(id)
  check(
    'S26 memory_remember 真入口：scope=private 落库，owner=claude',
    calls[0]?.name === 'memory_remember' && got?.owner === 'claude' && got?.scope === 'private' && /已写入/.test(out),
    JSON.stringify({ call: calls[0]?.name, got: got ?? null }),
  )
}

// S27：memory_update 真入口只换 last_editor，不碰 owner/scope。
{
  const { createUpdate } = await mod('lib/macro/defs/update.js')
  const { recordOwnerFor } = await mod('lib/macro/visibility.js')
  const id = idTricky
  await recordOwnerFor(
    { agent: { id: 'codex', session: { header: { cwd: ws } } } },
    () => '.dsh-meow',
    { id, level: 'fact', scope: 'workspace', visibility: 'workspace' },
  )
  const flow = {
    async call() {
      return { text: '已更新 memory_update', value: { id } }
    },
    async applyLinks() {
      return ''
    },
  }
  const def = createUpdate({ flow, meowDir: () => '.dsh-meow' })
  const out27 = await def.execute(
    { id, content: '被 claude 改过的正文', allowShrink: true },
    { agent: { id: 'claude', session: { header: { cwd: ws } } } },
  )
  const got = store.ownersOf([id]).get(id)
  check(
    'S27 memory_update 真入口：last_editor 变 claude，owner 仍是 codex、scope 不动',
    got?.owner === 'codex' && got?.scope === 'workspace' && got?.last_editor === 'claude',
    JSON.stringify({ got: got ?? null, out: String(out27?.text ?? out27).slice(0, 160) }),
  )
}

// S28：重复写入没带 scope 时不能把原来的 private 降成 workspace。
{
  const id = `0mnew002-${'a'.repeat(26)}`
  store.record(id, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
  store.record(id, { owner: 'codex', level: 'fact' })
  const got = store.ownersOf([id]).get(id)
  check(
    'S28 重复写入未带 scope：保留原 private，不静默降级',
    got?.scope === 'private' && got?.visibility === 'private',
    JSON.stringify(got ?? null),
  )
}

// S29：合并写入走 DSH helper 时，没传 scope 不能降级，也不能把 owner 从 codex 换成 claude。
{
  const { recordOwnerFor } = await mod('lib/macro/visibility.js')
  const id = `0mnew003-${'b'.repeat(26)}`
  await recordOwnerFor(
    { agent: { id: 'codex', session: { header: { cwd: ws } } } },
    () => '.dsh-meow',
    { id, level: 'fact', scope: 'private', visibility: 'private' },
  )
  await recordOwnerFor(
    { agent: { id: 'claude', session: { header: { cwd: ws } } } },
    () => '.dsh-meow',
    { id, level: 'fact' },
  )
  const got = store.ownersOf([id]).get(id)
  check(
    'S29 DSH 合并写入未带 scope：保留 private / owner=codex，只换 last_editor',
    got?.owner === 'codex' && got?.scope === 'private' && got?.visibility === 'private' && got?.last_editor === 'claude',
    JSON.stringify(got ?? null),
  )
}

// ── S30–S35 注入 / dream 也不能绕过 private ───────────────────
// 0.47 只把工具读侧接上了 hidden；常驻注入和 dream 账本是引擎自己查库、自己拼文本，
// 不经过 withVisibility。这里用同一份临时库和真实归属账把两条侧门钉死。
{
  const { visibilityFor } = await mod('lib/macro/visibility.js')
  const execB = { agent: { id: 'claude', session: { header: { cwd: ws } } } }
  const execA = { agent: { id: 'codex', session: { header: { cwd: ws } } } }

  // 走 db.insert 而不是裸 INSERT：id 必须用引擎真正落库的那个（0.48 首版夹具
  // 固定 id 没落库，hidden 集合和真实行对不上，private 就漏出来了）。
  const idPrivInj = `0mprvinj-${'a'.repeat(26)}`
  const idVisInj = `0mvisinj-${'b'.repeat(26)}`
  const idVisWritten = `0mwrvinj-${'c'.repeat(26)}`
  const privInj = db.insert({
    id: idPrivInj,
    level: 'fact',
    content: '注入私有炮台词：只有 codex 自己该看见。',
    importance: 3,
    keywords: ['注入私有炮台词'],
    project: 'share',
    source_session: 'sess-reinj-b',
  })
  const visInj = db.insert({
    id: idVisInj,
    level: 'fact',
    content: '注入可见炮台词：所有 agent 都该看见。',
    importance: 3,
    keywords: ['注入可见炮台词'],
    project: 'share',
  })
  const visWritten = db.insert({
    id: idVisWritten,
    level: 'fact',
    content: '重放可见炮台词：这个会话自己写的那条。',
    importance: 3,
    keywords: ['重放可见炮台词'],
    project: 'share',
    source_session: 'sess-reinj-b',
  })
  store.record(idPrivInj, { owner: 'codex', scope: 'private', level: 'fact' })
  store.record(idVisInj, { owner: 'codex', scope: 'workspace', level: 'fact' })
  store.record(idVisWritten, { owner: 'codex', scope: 'workspace', level: 'fact' })
  // hidden 必须在写归属之后再算：0.48 首版把这两行放在夹具前面，集合里根本没有新 id。
  const hiddenB = visibilityFor(execB, () => '.dsh-meow')?.visibility?.hidden ?? null
  const hiddenA = visibilityFor(execA, () => '.dsh-meow')?.visibility?.hidden ?? null

  const injB = Meow.buildInjection(db, ws, 'sess-inj-b', '注入私有炮台词', { hidden: hiddenB }, '.dsh-meow')
  const injA = Meow.buildInjection(db, ws, 'sess-inj-a', '注入私有炮台词', { hidden: hiddenA }, '.dsh-meow')
  check(
    'S30 首轮快照按 hidden 过滤：别人的 private 人格条不出现，自己仍看得到',
    !!injB && !injB.text.includes('人格层的私事') && !injB.injectedIds.includes(idSoul) && !!injA && injA.text.includes('人格层的私事'),
    (injB?.text ?? '').split('\n').slice(0, 2).join(' | ').slice(0, 150),
  )

  Meow.setCurrentProject(ws, 'sess-hit-b', 'share', '.dsh-meow')
  Meow.setCurrentProject(ws, 'sess-hit-a', 'share', '.dsh-meow')
  const hitOpts = { hitTopK: 5, injectFloor: 0, injectQuestionFloor: 0, injectSessionBudget: 0, injectMaxChars: 0 }
  const hitB = Meow.buildHitInjection(db, ws, 'sess-hit-b', '注入私有炮台词', { ...hitOpts, hidden: hiddenB }, '.dsh-meow')
  const hitA = Meow.buildHitInjection(db, ws, 'sess-hit-a', '注入私有炮台词', { ...hitOpts, hidden: hiddenA }, '.dsh-meow')
  check(
    'S31 命中注入按 hidden 过滤：private 不进候选、不占 topK，可见条目照常注入',
    !!hitB && hitB.text.includes('注入可见炮台词') && !hitB.text.includes('注入私有炮台词') && !!hitA && hitA.text.includes('注入私有炮台词'),
    (hitB?.text ?? '').split('\n').slice(0, 2).join(' | ').slice(0, 150) +
      ` [priv=${hitB?.text.includes('注入私有炮台词')} vis=${hitB?.text.includes('注入可见炮台词')} hidden=${hiddenB?.size ?? 0}]`,
  )

  const reB = Meow.buildReinjection(db, ws, 'sess-reinj-b', ['share'], { hidden: hiddenB, injectMaxChars: 0 }, '.dsh-meow')
  const reA = Meow.buildReinjection(db, ws, 'sess-reinj-b', ['share'], { hidden: hiddenA, injectMaxChars: 0 }, '.dsh-meow')
  check(
    'S32 压缩重放按 hidden 过滤：项目段和本会话写入段都不带 private',
    !!reB && reB.text.includes('重放可见炮台词') && !reB.text.includes('注入私有炮台词') && !!reA && reA.text.includes('注入私有炮台词'),
    (reB?.text ?? '').split('\n').slice(0, 2).join(' | ').slice(0, 150) +
      ` [priv=${reB?.text.includes('注入私有炮台词')} vis=${reB?.text.includes('重放可见炮台词')}]`,
  )

  db.logDream('可见梦账炮台词：只涉及可见条目', { plan: { rounds: 3, rows: 3, pairs: [{ a: idVisInj.slice(0, 8), b: idVisWritten.slice(0, 8) }], projects: ['share'] } }, '')
  db.logDream('私密梦账炮台词：引用 private 条目', { plan: { rounds: 7, rows: 7, pairs: [{ a: idPrivInj.slice(0, 8), b: idVisInj.slice(0, 8) }], projects: ['share'] } }, '')
  const rawDreams = Meow.readDreamLedger(ws, '.dsh-meow', 50, 0)
  const rawPriv = rawDreams.rows.find((r) => r.summary.includes('私密梦账炮台词'))
  const filtered = Meow.readDreamLedger(ws, '.dsh-meow', 50, 0, '', 0, 0, hiddenB)
  const visRank = filtered.rows.findIndex((r) => r.summary.includes('可见梦账炮台词')) + 1
  const rec = Meow.readDreamRecord(ws, '.dsh-meow', visRank, hiddenB)
  const byRef = Meow.readDreamRecordByRef(ws, '.dsh-meow', rawPriv?.id ?? 0, hiddenB)
  check(
    'S33 dream 列表/分页/按第几近展开按 hidden 过滤，引用 private 行的 ref 明确说 hidden',
    filtered.total === filtered.rows.length &&
      !filtered.rows.some((r) => r.summary.includes('私密梦账炮台词')) &&
      rec.row?.summary?.includes('可见梦账炮台词') &&
      byRef.missing === 'hidden',
    `total=${filtered.total} rank=${visRank} refMissing=${byRef.missing}`,
  )

  const dreamB = await eng.call('memory_admin', { action: 'dream', limit: 50 }, as('claude'))
  const dreamA = await eng.call('memory_admin', { action: 'dream', limit: 50 }, as('codex'))
  check(
    'S34 memory_admin dream 接上 hidden：别人的 private 账不出现，自己仍看得到',
    !dreamB.text.includes('7 轮 / 7 条') && dreamB.text.includes('3 轮 / 3 条') && dreamA.text.includes('7 轮 / 7 条'),
    dreamB.text.split('\n').slice(0, 2).join(' | ').slice(0, 150),
  )

  const vendorSrc = readFileSync(join(root, 'vendor', 'meow-memory', 'lib', 'index.js'), 'utf8')
  const indexSrc = readFileSync(join(root, 'lib', 'index.js'), 'utf8')
  check(
    'S35 注入 provider 已接线：引擎有 setInjectionHiddenProvider，插件 apply 注册',
    /function setInjectionHiddenProvider/.test(vendorSrc) && /setInjectionHiddenProvider\(/.test(indexSrc),
    `vendor=${/function setInjectionHiddenProvider/.test(vendorSrc)} index=${/setInjectionHiddenProvider\(/.test(indexSrc)}`,
  )
}

// ── P365：取代链读路径必须带上 exec.visibility.hidden，不能漏掉别人的 private ──
// [local-patch 2026-12-16 P365] `memory_read` / `memory_update` 的 successionNote 以前没传
// hidden，且 chain.isHiddenId 对生产完整 id 集合认不出短前缀，private 接手者会漏进链行。
const p365OldPriv = `0mp365aa-${'1'.repeat(27)}`
const p365NewPub = `0mp365bb-${'2'.repeat(27)}`
db.insert({
  id: p365OldPriv,
  level: 'fact',
  title: 'P365 私密旧条',
  content: `P365 私密旧条正文。\n（已被取代：${p365NewPub.slice(0, 8)}「P365 公开新条」，2026-12-16）`,
  project: 'p365',
  keywords: ['p365chain'],
  importance: 2,
  status: 'stale',
  created_at: Date.parse('2026-12-16T04:00:00.000Z'),
})
db.insert({
  id: p365NewPub,
  level: 'fact',
  title: 'P365 公开新条',
  content: 'P365 公开新条正文。',
  project: 'p365',
  keywords: ['p365chain'],
  importance: 2,
  status: 'active',
  created_at: Date.parse('2026-12-16T04:00:01.000Z'),
})
store.record(p365OldPriv, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
const p365Read = await eng.call('memory_read', { id: p365NewPub, neighbors: 0 }, as('claude'))
const p365ReadText = String(p365Read?.text ?? '')
check(
  'P365a read 回执不把别人 private 的旧条带进取代链',
  !p365ReadText.includes('0mp365aa') && !p365ReadText.includes('接手过'),
  p365ReadText.split('\n').find((l) => l.includes('0mp365aa') || l.includes('接手过')) ?? '',
)
const p365Upd = await eng.call('memory_update', { id: p365NewPub, content: 'P365 公开新条正文（claude 改）。' }, as('claude'))
const p365UpdText = String(p365Upd?.text ?? '')
check(
  'P365b update 回执不把别人 private 的旧条带进取代链',
  !p365UpdText.includes('0mp365aa') && !p365UpdText.includes('接手过'),
  p365UpdText.split('\n').find((l) => l.includes('0mp365aa') || l.includes('接手过')) ?? '',
)

const p365OldPub = `0mp365dd-${'3'.repeat(27)}`
const p365NewPriv = `0mp365ee-${'4'.repeat(27)}`
db.insert({
  id: p365OldPub,
  level: 'fact',
  title: 'P365 公开旧条',
  content: `P365 公开旧条正文。\n（已被取代：${p365NewPriv.slice(0, 8)}「P365 私密接手开头」，2026-12-16）`,
  project: 'p365',
  keywords: ['p365chain'],
  importance: 2,
  status: 'stale',
  created_at: Date.parse('2026-12-16T04:00:02.000Z'),
})
db.insert({
  id: p365NewPriv,
  level: 'fact',
  title: 'P365 私密新条',
  content: 'P365 私密接手开头：不给 claude 看。',
  project: 'p365',
  keywords: ['p365chain'],
  importance: 2,
  status: 'active',
  created_at: Date.parse('2026-12-16T04:00:03.000Z'),
})
store.record(p365NewPriv, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
const p365Why = await eng.call('memory_admin', { action: 'why', id: p365OldPub }, as('claude'))
const p365WhyText = String(p365Why?.text ?? '')
check(
  'P365c why 的链行说接手者藏在别人 private，不说被删/搬走',
  p365WhyText.includes('private') && !p365WhyText.includes('不在库里'),
  p365WhyText.split('\n').find((l) => l.includes('private') || l.includes('不在库里')) ?? p365WhyText.slice(-240),
)

// ── P374：合并回执里的 id 要完整，不能印成可能撞车的 8 位前缀 ──────────────
{
  const p374A = `0mp374aa-${'1'.repeat(32)}`
  const p374B = `0mp374aa-${'2'.repeat(32)}`
  for (const [id, n] of [[p374A, 1], [p374B, 2]]) {
    db.insert({
      id,
      level: 'fact',
      title: `P374 撞车条 ${n}`,
      content: `P374 合并回执撞车测试正文 ${n}：这条内容支持合并。`,
      project: 'p374',
      keywords: ['p374merge'],
      importance: 2,
      status: 'active',
      created_at: Date.parse(`2026-12-16T04:01:0${n}.000Z`),
    })
  }
  const p374Res = await eng.call(
    'memory_remember',
    {
      content: 'P374 合并回执撞车测试正文 1：这条内容支持合并。',
      level: 'fact',
      project: 'p374',
      keywords: ['p374merge'],
      importance: 2,
    },
    as('claude'),
  )
  const p374Text = String(p374Res?.text ?? '')
  const p374MergedId = /这条并进了已有条目 ([0-9a-z][0-9a-z-]*?)（/.exec(p374Text)?.[1] ?? ''
  check(
    'P374 合并回执印完整 id，不再把同 8 位前缀的两条写成同一个「这条并进了已有条目 0mp374aa」',
    (p374MergedId === p374A || p374MergedId === p374B) &&
      p374Text.includes(`这条并进了已有条目 ${p374MergedId}（`) &&
      !p374Text.includes('这条并进了已有条目 0mp374aa（'),
    p374Text.split('\n').find((l) => l.includes('这条并进了已有条目'))?.slice(0, 180) ?? p374Text.slice(0, 160),
  )
}

// ── P375：更新回执与歧义清单里的短 id 也要唯一，不能把同前缀两条印成同一个 ──
{
  const p375A = `0mp375aa-${'1'.repeat(32)}`
  const p375B = `0mp375aa-${'2'.repeat(32)}`
  for (const [id, n] of [[p375A, 1], [p375B, 2]]) {
    db.insert({
      id,
      level: 'fact',
      title: `P375 撞车条 ${n}`,
      content: `P375 更新回执撞车测试正文 ${n}：两条同前缀但内容不同。`,
      project: 'p375',
      keywords: ['p375update'],
      importance: 2,
      status: 'active',
      created_at: Date.parse(`2026-12-16T04:02:0${n}.000Z`),
    })
  }
  const p375Upd = await eng.call('memory_update', { id: p375A, content: 'P375 更新后的正文。' }, as('claude'))
  const p375UpdText = String(p375Upd?.text ?? '')
  check(
    'P375a memory_update 成功回执印唯短前缀（同 8 位前缀两条时不再印成歧义 id）',
    p375UpdText.includes('✅ 已更新（fact 0mp375aa-1）') && !p375UpdText.includes('✅ 已更新（fact 0mp375aa）'),
    p375UpdText.split('\n')[0]?.slice(0, 160) ?? '',
  )
  const p375Ambig = await eng
    .call('memory_update', { id: '0mp375aa', content: 'P375 歧义更新。' }, as('claude'))
    .catch((e) => ({ text: String(e?.message ?? e) }))
  const p375AmbigText = String(p375Ambig?.text ?? '')
  check(
    'P375b memory_update 的歧义清单给两条不同可照抄的前缀，不再都印 fact:0mp375aa',
    p375AmbigText.includes('fact:0mp375aa-1') && p375AmbigText.includes('fact:0mp375aa-2') &&
      !p375AmbigText.includes('fact:0mp375aa P375'),
    p375AmbigText.split('\n').find((l) => l.includes('memory_update'))?.slice(0, 200) ?? p375AmbigText.slice(0, 160),
  )
}

// ── P380：唯短前缀必须跨层唯一（findByIdAll 全表找，不能只在同层查） ──────────
{
  const p380F = `0mp380aa-${'1'.repeat(32)}`
  const p380L = `0mp380aa-${'2'.repeat(32)}`
  db.insert({
    id: p380F,
    level: 'fact',
    title: 'P380 跨层撞车 fact',
    content: 'P380 跨层同前缀 fact 正文。',
    project: 'p380',
    keywords: ['p380unique'],
    importance: 2,
    status: 'active',
    created_at: Date.parse('2026-12-16T05:15:01.000Z'),
  })
  db.insert({
    id: p380L,
    level: 'lesson',
    title: 'P380 跨层撞车 lesson',
    content: 'P380 跨层同前缀 lesson 正文。',
    project: 'p380',
    keywords: ['p380unique'],
    importance: 2,
    status: 'active',
    created_at: Date.parse('2026-12-16T05:15:02.000Z'),
  })
  const p380Upd = await eng.call('memory_update', { id: p380F, content: 'P380 更新后的正文。' }, as('claude'))
  const p380UpdText = String(p380Upd?.text ?? '')
  check(
    'P380 回执短 id 跨层唯一（fact 与 lesson 同 8 位前缀时，update 回执不再只印 0mp380aa）',
    p380UpdText.includes('✅ 已更新（fact 0mp380aa-1）') && !p380UpdText.includes('✅ 已更新（fact 0mp380aa）'),
    p380UpdText.split('\n')[0]?.slice(0, 160) ?? '',
  )
}

// ── P381：read 拒看别人 private 时的提示 id 也要唯短前缀 ──────────────
{
  const p381Priv = `0mp381aa-${'1'.repeat(32)}`
  const p381Pub = `0mp381aa-${'2'.repeat(32)}`
  for (const [id, title, content] of [
    [p381Priv, 'P381 私密条', 'P381 私密正文：不给 claude 看。'],
    [p381Pub, 'P381 公开兄弟条', 'P381 公开正文：同前缀兄弟。'],
  ]) {
    db.insert({
      id,
      level: 'fact',
      title,
      content,
      project: 'p381',
      keywords: ['p381private'],
      importance: 2,
      status: 'active',
      created_at: id === p381Priv ? Date.parse('2026-12-16T05:20:01.000Z') : Date.parse('2026-12-16T05:20:02.000Z'),
    })
  }
  store.record(p381Priv, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
  const p381Read = await eng.call('memory_read', { id: p381Priv, neighbors: 0 }, as('claude'))
  const p381Text = String(p381Read?.text ?? '')
  check(
    'P381 memory_read 拒看 private 时提示的是唯短前缀（同前缀有公开兄弟条时不印成歧义 0mp381aa）',
    p381Text.includes('这条（0mp381aa-1）是另一个 agent 的 private') && !p381Text.includes('这条（0mp381aa）'),
    p381Text.split('\n')[0]?.slice(0, 160) ?? '',
  )
}

// ── P383：why 拒看别人 private 时的提示 id 也要唯短前缀 ──────────────
{
  const p383Priv = `0mp383aa-${'1'.repeat(32)}`
  const p383Pub = `0mp383aa-${'2'.repeat(32)}`
  for (const [id, title, content] of [
    [p383Priv, 'P383 私密条', 'P383 私密正文：不给 claude 看。'],
    [p383Pub, 'P383 公开兄弟条', 'P383 公开正文：同前缀兄弟。'],
  ]) {
    db.insert({
      id,
      level: 'fact',
      title,
      content,
      project: 'p383',
      keywords: ['p383private'],
      importance: 2,
      status: 'active',
      created_at: id === p383Priv ? Date.parse('2026-12-16T05:25:01.000Z') : Date.parse('2026-12-16T05:25:02.000Z'),
    })
  }
  store.record(p383Priv, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
  const p383Why = await eng.call('memory_admin', { action: 'why', id: p383Priv }, as('claude'))
  const p383Text = String(p383Why?.text ?? '')
  check(
    'P383 memory_admin why 拒看 private 时提示的是唯短前缀（同前缀有公开兄弟条时不印成歧义 0mp383aa）',
    p383Text.includes('这条（0mp383aa-1）是另一个 agent 的 private') && !p383Text.includes('这条（0mp383aa）'),
    p383Text.split('\n').find((l) => l.includes('private'))?.slice(0, 160) ?? p383Text.slice(0, 160),
  )
}

// ── P388：梦境账本按唯短前缀隐藏 private，不能按 8 位前缀误伤同前缀公开兄弟 ──
{
  const p388Pub = `0mp388aa-${'1'.repeat(32)}`
  const p388Priv = `0mp388aa-${'2'.repeat(32)}`
  for (const [id, title, content] of [
    [p388Pub, 'P388 公开兄弟条', 'P388 公开正文：同前缀公开兄弟。'],
    [p388Priv, 'P388 私密条', 'P388 私密正文：不给别人看。'],
  ]) {
    db.insert({
      id,
      level: 'fact',
      title,
      content,
      project: 'p388',
      keywords: ['p388dream'],
      importance: 2,
      status: 'active',
      created_at: id === p388Pub ? Date.parse('2026-12-16T05:57:01.000Z') : Date.parse('2026-12-16T05:57:02.000Z'),
    })
  }
  db.logDream(
    'P388 公开梦境账：只引用公开兄弟 0mp388aa-1',
    { plan: { rounds: 11, rows: 11, pairs: [{ a: '0mp388aa-1', b: '0mp388cc-1' }], projects: ['p388'] } },
    '',
  )
  db.logDream(
    'P388 私密梦境账：引用隐藏条目 0mp388aa-2',
    { plan: { rounds: 12, rows: 12, pairs: [{ a: '0mp388aa-2', b: '0mp388cc-2' }], projects: ['p388'] } },
    '',
  )
  db.logDream(
    'P388 旧账本裸 8 位引用：0mp388aa',
    { plan: { rounds: 13, rows: 13, pairs: [{ a: '0mp388aa', b: '0mp388cc-3' }], projects: ['p388'] } },
    '',
  )
  const p388Raw = Meow.readDreamLedger(ws, '.dsh-meow', 200, 0)
  const p388RawPub = p388Raw.rows.find((r) => r.summary.includes('P388 公开梦境账'))
  const p388RawPriv = p388Raw.rows.find((r) => r.summary.includes('P388 私密梦境账'))
  const p388Hidden = new Set([p388Priv])
  const p388Vis = Meow.readDreamLedger(ws, '.dsh-meow', 200, 0, '', 0, 0, p388Hidden)
  const p388VisPub = p388Vis.rows.some((r) => r.summary.includes('P388 公开梦境账'))
  const p388VisPriv = p388Vis.rows.some((r) => r.summary.includes('P388 私密梦境账'))
  const p388VisLegacy = p388Vis.rows.some((r) => r.summary.includes('P388 旧账本裸 8 位引用'))
  check(
    'P388a 梦境列表按唯短前缀隐藏 private：同 8 位前缀公开兄弟的账本不被误隐藏',
    p388VisPub && !p388VisPriv && p388Vis.total === p388Vis.rows.length,
    `pub=${p388VisPub} priv=${p388VisPriv} total=${p388Vis.total}/${p388Vis.rows.length}`,
  )
  check(
    'P388c 旧账本里只写裸 8 位的 private 引用仍按边界识别并隐藏，不因公开兄弟漏出',
    !p388VisLegacy,
    `legacyVisible=${p388VisLegacy}`,
  )
  const p388RefPub = Meow.readDreamRecordByRef(ws, '.dsh-meow', p388RawPub?.id ?? 0, p388Hidden)
  const p388RefPriv = Meow.readDreamRecordByRef(ws, '.dsh-meow', p388RawPriv?.id ?? 0, p388Hidden)
  check(
    'P388b 按引用读：公开账本仍可读，私密账本明确 hidden',
    !!p388RefPub.row?.summary?.includes('P388 公开梦境账') && p388RefPriv.missing === 'hidden',
    `pub=${p388RefPub.missing ?? 'ok'} priv=${p388RefPriv.missing ?? (p388RefPriv.row ? 'row' : 'none')}`,
  )
}

// ── P398：蓝图树附带信息不能把别人的 private 父/子标题、id 带进回执 ──────────
{
  const p398PrivParent = `0mp398aa-${'1'.repeat(32)}`
  const p398Pub = `0mp398aa-${'2'.repeat(32)}`
  const p398PubParent = `0mp398cc-${'3'.repeat(32)}`
  const p398PubChild = `0mp398dd-${'4'.repeat(32)}`
  const p398PrivOnly = `0mp398aa-${'5'.repeat(32)}`
  for (const [id, title, content] of [
    [p398PrivParent, 'P398 私密父节点', 'P398 私密父节点正文：只给 codex 看，别从树回执漏给 claude。'],
    [p398Pub, 'P398 公开节点', 'P398 公开节点正文：claude 可读。'],
    [p398PubParent, 'P398 公开另一父', 'P398 公开另一父正文。'],
    [p398PubChild, 'P398 公开子节点', 'P398 公开子节点正文。'],
    [p398PrivOnly, 'P398 只有私密父的节点', 'P398 只有私密父的节点正文：claude 可读。'],
  ]) {
    db.insert({
      id,
      level: 'fact',
      title,
      content,
      project: 'p398',
      keywords: ['p398tree'],
      importance: 2,
      status: 'active',
      created_at: Date.parse('2026-12-16T07:15:00.000Z') + id.charCodeAt(id.length - 1),
    })
  }
  store.record(p398PrivParent, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
  db.p('CREATE TABLE IF NOT EXISTS memory_tree (child_id TEXT NOT NULL, parent_id TEXT NOT NULL, blueprint_id TEXT, created_at INTEGER NOT NULL)').run()
  const edge = db.p('INSERT INTO memory_tree (child_id, parent_id, blueprint_id, created_at) VALUES (?, ?, ?, ?)')
  edge.run(p398Pub, p398PrivParent, 'p398-bp', 1)
  edge.run(p398Pub, p398PubParent, 'p398-bp', 2)
  edge.run(p398PubChild, p398Pub, 'p398-bp', 3)
  edge.run(p398PrivOnly, p398PrivParent, 'p398-bp', 4)
  const p398ReadPub = await eng.call('memory_read', { id: p398Pub, neighbors: 0 }, as('claude'))
  const p398Text = String(p398ReadPub?.text ?? '')
  check(
    'P398a memory_read 的蓝图树段落不显示别人的 private 父节点标题和 id，可见父/子仍保留',
    p398Text.includes('蓝图树：') &&
      p398Text.includes('P398 公开另一父') &&
      p398Text.includes('P398 公开子节点') &&
      !p398Text.includes('P398 私密父节点正文') &&
      !p398Text.includes('0mp398aa-1'),
    p398Text.split('\n').find((l) => l.includes('蓝图树'))?.slice(0, 200) ?? p398Text.slice(0, 200),
  )
  const p398ReadOnly = await eng.call('memory_read', { id: p398PrivOnly, neighbors: 0 }, as('claude'))
  const p398OnlyText = String(p398ReadOnly?.text ?? '')
  check(
    'P398b 节点的父/子全被 hidden 过滤后，不打印蓝图树层号也不提 private 节点',
    !p398OnlyText.includes('蓝图树：') && !p398OnlyText.includes('0mp398aa-1'),
    p398OnlyText.split('\n').find((l) => l.includes('蓝图树'))?.slice(0, 200) ?? p398OnlyText.slice(-160),
  )
  const p398ReadOwn = await eng.call('memory_read', { id: p398Pub, neighbors: 0 }, as('codex'))
  const p398OwnText = String(p398ReadOwn?.text ?? '')
  check(
    'P398 阳性对照：codex 作为 private 条目主人仍能在树回执里看到它',
    p398OwnText.includes('P398 私密父节点正文') && p398OwnText.includes('0mp398aa-1'),
    p398OwnText.split('\n').find((l) => l.includes('蓝图树'))?.slice(0, 200) ?? p398OwnText.slice(0, 200),
  )
}

// ── P399：短前缀 memory_read 也要带出来源附注里的版本留底提示 ──────────────
const p399Wrote = await eng.call(
  'memory_remember',
  {
    content: 'P399 版本留底第一版：短前缀读取也要看见能退旧版。',
    level: 'fact',
    project: 'p399',
    keywords: ['p399revision', '版本留底'],
    importance: 2,
  },
  as('claude'),
)
const p399Id =
  p399Wrote.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(p399Wrote.text)?.[1] ?? ''
check('P399 夹具写入成功', p399Id !== '', p399Id)
await eng.call(
  'memory_update',
  { id: p399Id, content: 'P399 版本留底第二版：改过之后来源附注应提示留底。' },
  as('claude'),
)
let p399Short = ''
for (let n = 8; n <= p399Id.length; n += 1) {
  const prefix = p399Id.slice(0, n)
  const matched = Meow.readRowsByIds(ws, '.dsh-meow', [prefix])
  if ((matched.rows?.length ?? 0) === 1) {
    p399Short = prefix
    break
  }
}
check('P399 找到全库唯一短前缀', p399Short.length >= 8 && p399Short !== p399Id, p399Short)
const p399ReadShort =
  p399Short === '' ? { text: '' } : await eng.call('memory_read', { id: p399Short, neighbors: 0 }, as('claude'))
const p399ShortText = String(p399ReadShort?.text ?? '')
check(
  'P399a 短前缀读取 memory_read 仍显示「手里留着最近 1 版旧正文能退回去」',
  p399ShortText.includes('P399 版本留底第二版') &&
    p399ShortText.includes('手里留着最近 1 版旧正文能退回去'),
  p399ShortText.split('\n').filter((l) => /来源|留底|旧正文|🕘|📜/.test(l)).join(' | ').slice(0, 320) ||
    p399ShortText.slice(0, 160),
)
const p399ReadFull = await eng.call('memory_read', { id: p399Id, neighbors: 0 }, as('claude'))
const p399FullText = String(p399ReadFull?.text ?? '')
check(
  'P399b 阳性对照：完整 id 读取显示同一句版本留底提示',
  p399FullText.includes('手里留着最近 1 版旧正文能退回去'),
  p399FullText.split('\n').filter((l) => /来源|留底|旧正文|🕘|📜/.test(l)).join(' | ').slice(0, 320),
)

// ── S7 归属账坏了也不挡写入 ─────────────────────────────────
db.db.exec('DROP TABLE mem_owner')
const stillWrites = await eng.call(
  'memory_remember',
  { content: '归属账：表被我删了，这条照样得写进去。', level: 'fact', project: 'share', keywords: [KEY], importance: 2 },
  as('codex'),
)
check('S7 mem_owner 表没了，记忆照旧写入成功', stillWrites.refused !== true && /写入|已记|✅/.test(stillWrites.text), stillWrites.text.split('\n')[0]?.slice(0, 120) ?? '')

// ── S13 8 位前缀撞车不许乱标 ──────────────────────────────────
// 同一 36 ms 窗口里连写的几条前缀一模一样。撞车时「随手取第一条」会把私事标成 [global]
// （Linux CI 上真发生过，docs/INTERNAL.md 9.292）。这里用一个独立内存库把三种情形钉死，
// 不依赖「本机跑得快不快」这种时序条件。
{
  const { tagOwners } = await mod('lib/core/owner.js')
  const mem = new DatabaseSync(':memory:')
  const ms = createOwnerStore(mem)
  const PRE = '0mwy5o7ac'
  const gid = `${PRE}-${'b'.repeat(26)}`
  ms.record(`${PRE}-${'a'.repeat(26)}`, { owner: 'codex', scope: 'private', level: 'fact' })
  ms.record(gid, { owner: 'codex', scope: 'global', level: 'fact' })
  ms.record(`0mzzzzzzz-${'c'.repeat(26)}`, { owner: 'codex', scope: 'private', level: 'fact' })
  ms.record(`0mzzzzzzz-${'d'.repeat(26)}`, { owner: 'codex', scope: 'private', level: 'fact' })

  const exact = tagOwners('`[' + gid + ']` 正文', ms, 'claude')
  check('S13 完整 id 精确命中，标的是那一条自己的 scope', exact.includes('[global]'), exact)

  const clash = tagOwners('- 0mwy5o7a（fact）正文', ms, 'claude')
  check('S13 前缀撞车且 scope 不同 → 不标（不猜、不说假话）', !/\[global\]|\[self\]|\[agent:/.test(clash), clash)

  const same = tagOwners('- 0mzzzzzzz（fact）正文', ms, 'claude')
  check(
    'S13 前缀撞车但 owner/scope 相同 → 照标，且标签在 id 后面而不是插进 id 中间',
    same.includes('0mzzzzzzz`[agent:codex]`'),
    same,
  )
}

// ── S16–S19 星图：private 不能从 recall / bridge / inspect 漏出去 ────────────
// 星图是另一条直接读库再拼文本的路：它不经过 meow 的 filterSearchable，也不经过
// memory_read 的直读守卫。这里用一个不启动 DSH 的纯过滤模块钉住出口行为。
let privacy = null
try {
  privacy = await mod('vendor/dsh-memory-nebula/lib/host/privacy.js')
} catch (err) {
  console.log(`（星图 private 过滤模块尚未实现：${err?.code || err?.message || err}）`)
}
const hidden = new Set(['0mpriv00', '0mpriv01', '0mpriv02', '0mpriv03', '0mpriv04'])
check(
  'S16 星图认得 hidden 账本：短 id 前缀与完整 id 都算隐藏',
  !!privacy &&
    privacy.hiddenOf({ visibility: { hidden } }) === hidden &&
    privacy.isHiddenId(hidden, '0mpriv00-aaaaaaaaaaaaaaaaaaaaaaaaaa') === true &&
    privacy.isHiddenId(hidden, '0mvis000-bbbbbbbbbbbbbbbbbbbbbbbbbb') === false,
  privacy ? '' : 'privacy.js 未导出 hiddenOf/isHiddenId',
)

const recallRaw = {
  query: '测试',
  scans: 2,
  scanned: 9,
  folded: 1,
  nodes: 12,
  seeds: [{ id: '0mpriv02-cccccccccccccccccccccccccc', label: '隐藏种子' }],
  hits: [
    { id: '0mpriv00-aaaaaaaaaaaaaaaaaaaaaaaaaa', uid: 'a', label: '私密甲', score: 0.9, also: [] },
    {
      id: '0mvis000-bbbbbbbbbbbbbbbbbbbbbbbbbb',
      uid: 'b',
      label: '可见乙',
      score: 0.8,
      also: ['0mpriv01-dddddddddddddddddddddddddd', '0mvis001-eeeeeeeeeeeeeeeeeeeeeeeeee'],
    },
  ],
}
const recallSafe = privacy ? privacy.filterRecallResult(recallRaw, hidden) : recallRaw
check(
  'S17 nebula_recall 的命中、种子与同题副本都过滤 private，且不误伤可见条目',
  recallSafe.hits.length === 1 &&
    recallSafe.hits[0].id === '0mvis000-bbbbbbbbbbbbbbbbbbbbbbbbbb' &&
    recallSafe.hits[0].also.length === 1 &&
    recallSafe.hits[0].also[0] === '0mvis001-eeeeeeeeeeeeeeeeeeeeeeeeee' &&
    recallSafe.seeds.length === 0 &&
    !JSON.stringify(recallSafe).includes('私密甲'),
  JSON.stringify(recallSafe.hits),
)

const bridgeRaw = {
  items: [
    { id: '0mpriv03-ffffffffffffffffffffffffffff', uid: 'f', title: '私密丙', label: '私密丙', level: 'fact', wsTitle: '工作区', why: ['同项目'] },
    { id: '0mvis002-11111111111111111111111111', uid: '1', title: '可见丁', label: '可见丁', level: 'fact', wsTitle: '工作区', why: ['同关键词'] },
  ],
  seeds: [{ id: '0mpriv03-ffffffffffffffffffffffffffff', title: '私密丙' }],
  text: '- 【事实·工作区】私密丙 —— 同项目\n- 【事实·工作区】可见丁 —— 同关键词',
  stats: { seedCount: 1, considered: 2, picked: 2, chars: 60, hops: 1 },
}
const bridgeSafe = privacy ? privacy.filterBridgeResult(bridgeRaw, hidden) : bridgeRaw
check(
  'S18 nebula_bridge 过滤 private 条目后重排正文，标题不从旧 text 漏出',
  bridgeSafe.items.length === 1 &&
    bridgeSafe.items[0].title === '可见丁' &&
    bridgeSafe.seeds.length === 0 &&
    bridgeSafe.stats.picked === 1 &&
    bridgeSafe.text.includes('可见丁') &&
    !bridgeSafe.text.includes('私密丙') &&
    !bridgeSafe.text.includes('0mpriv03'),
  bridgeSafe.text.slice(0, 120),
)

const detailHidden = privacy
  ? privacy.filterDetail({ id: '0mpriv04-22222222222222222222222222', title: '私密戊', neighbors: [] }, hidden)
  : null
const detailVisible = privacy
  ? privacy.filterDetail(
      {
        id: '0mvis003-33333333333333333333333333',
        title: '可见己',
        degree: 2,
        neighbors: [
          { id: '0mpriv04-22222222222222222222222222', label: '私密戊', type: 'same_project', weight: 0.9 },
          { id: '0mvis004-44444444444444444444444444', label: '可见庚', type: 'same_keyword', weight: 0.8 },
        ],
      },
      hidden,
    )
  : null
check(
  'S19 nebula_inspect 对 private 本条直接隐藏，可见条目的私有邻居也剔掉',
  detailHidden === null &&
    !!detailVisible &&
    detailVisible.neighbors.length === 1 &&
    detailVisible.neighbors[0].label === '可见庚' &&
    detailVisible.degree === 1,
  JSON.stringify(detailVisible),
)

// S20：纯函数对了，还得确认星图工具出口真的把 exec 里的账本接上——否则函数写得再对，
// 生产里 execute 仍是 `async execute(args = {})`，hidden 永远是 null。
const nebulaSrc = readFileSync(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'index.js'), 'utf8')
check(
  'S20 星图七条读/写口都接 exec，并在出口调用过滤函数',
  (nebulaSrc.match(/async execute\(args = \{\}, exec\)/g) || []).length >= 7 &&
    /filterRecallResult\(raw, hidden\)/.test(nebulaSrc) &&
    /filterBridgeResult\(raw, hidden\)/.test(nebulaSrc) &&
    /filterDetail\(raw, hidden\)/.test(nebulaSrc) &&
    /filterPathResult\(raw, hidden\)/.test(nebulaSrc) &&
    /filterStatsOverview\(await nebula\.overviewAsync/.test(nebulaSrc) &&
    /filterHygieneResult\(await nebula\.hygieneAsync/.test(nebulaSrc) &&
    /isHiddenId\(hidden, raw\.id\)/.test(nebulaSrc) &&
    /isHiddenId\(hidden, a\) \|\| isHiddenId\(hidden, b\)/.test(nebulaSrc),
  `execute(args, exec) 计数 ${(nebulaSrc.match(/async execute\(args = \{\}, exec\)/g) || []).length}`,
)

// S21：路径是证据链。链上有一个 private 节点时，删掉它再拼会伪造一条 A→C 的边，
// 所以整条不给，且要能区分「经过私事」与「没有关系」。
const pathRaw = {
  found: true,
  hops: 2,
  score: 0.42,
  nodes: [
    { id: '0mvis010-aaaaaaaaaaaaaaaaaaaaaaaaaa', label: '可见起点' },
    { id: '0mpriv02-cccccccccccccccccccccccccc', label: '私密中转' },
    { id: '0mvis011-bbbbbbbbbbbbbbbbbbbbbbbbbb', label: '可见终点' },
  ],
  edges: [
    { a: '0mvis010-aaaaaaaaaaaaaaaaaaaaaaaaaa', b: '0mpriv02-cccccccccccccccccccccccccc', w: 0.7, t: 'same_keyword', why: '同词' },
    { a: '0mpriv02-cccccccccccccccccccccccccc', b: '0mvis011-bbbbbbbbbbbbbbbbbbbbbbbbbb', w: 0.6, t: 'same_project', why: '同项目' },
  ],
}
const pathSafe = privacy ? privacy.filterPathResult(pathRaw, hidden) : pathRaw
const pathVisibleRaw = {
  ...pathRaw,
  nodes: [pathRaw.nodes[0], pathRaw.nodes[2]],
  edges: [{ a: pathRaw.nodes[0].id, b: pathRaw.nodes[2].id, w: 0.5, t: 'same_keyword', why: '同词' }],
}
const pathVisible = privacy ? privacy.filterPathResult(pathVisibleRaw, hidden) : pathVisibleRaw
check(
  'S21 nebula_path 的链经过 private 就整条不给（不说成没有关系），全可见的链原样返回',
  pathSafe.privateBlocked === true &&
    pathSafe.found === false &&
    pathSafe.nodes.length === 0 &&
    !JSON.stringify(pathSafe).includes('私密中转') &&
    pathVisible === pathVisibleRaw,
  JSON.stringify(pathSafe),
)

// S22：统计的枢纽榜带标题。全图计数保留，但榜单不能出现 private 条目。
const statsRaw = {
  stats: { nodes: 9, edges: 8, workspaces: 2, sessions: 3, orphans: 1, avgDegree: 1.78 },
  hubs: [
    { id: '0mpriv00-aaaaaaaaaaaaaaaaaaaaaaaaaa', label: '私密枢纽', ws: '工作区', level: 'fact', degree: 9, importance: 2 },
    { id: '0mvis012-dddddddddddddddddddddddddd', label: '可见枢纽', ws: '工作区', level: 'fact', degree: 4, importance: 2 },
  ],
}
const statsSafe = privacy ? privacy.filterStatsOverview(statsRaw, hidden) : statsRaw
check(
  'S22 nebula_stats 的枢纽榜滤掉 private，可见枢纽与全图计数都还在',
  statsSafe.hubs.length === 1 &&
    statsSafe.hubs[0].label === '可见枢纽' &&
    statsSafe.stats.nodes === 9 &&
    !JSON.stringify(statsSafe).includes('私密枢纽'),
  JSON.stringify(statsSafe.hubs),
)

// S23：体检条目带标题和 id。dup/contain 只要一端是 private，整条不列。
const hygieneRaw = {
  total: 4,
  counts: { dup: 1, contain: 1, unread: 1, thin: 1 },
  items: {
    dup: [{ a: { id: '0mpriv03-eeeeeeeeeeeeeeeeeeeeeeeeee', label: '私密甲' }, b: { id: '0mvis013-ffffffffffffffffffffffffffff', label: '可见甲' }, sim: 0.9 }],
    contain: [{ id: '0mvis014-11111111111111111111111111', label: '可见乙', other: '0mpriv04-22222222222222222222222222', otherLabel: '私密乙' }],
    unread: [{ id: '0mpriv02-cccccccccccccccccccccccccc', label: '私密丙' }],
    thin: [{ id: '0mvis015-33333333333333333333333333', label: '可见丙', degree: 1, avg: 0.2 }],
  },
}
const hygieneSafe = privacy ? privacy.filterHygieneResult(hygieneRaw, hidden) : hygieneRaw
check(
  'S23 nebula_hygiene 的条目只要一端是 private 就整条不列，可见条目不动',
  hygieneSafe.items.dup.length === 0 &&
    hygieneSafe.items.contain.length === 0 &&
    hygieneSafe.items.unread.length === 0 &&
    hygieneSafe.items.thin.length === 1 &&
    hygieneSafe.items.thin[0].label === '可见丙' &&
    !JSON.stringify(hygieneSafe).includes('私密'),
  JSON.stringify(hygieneSafe.items),
)

// P467：归属记账失败时，明确要 private 的新条目不能静默留在 active。
{
  const p467Trig = 'p467_block_owner_insert'
  // S7 故意 DROP 过 mem_owner；这里先让新的 ownerStore 把表建回来，再注入写失败。
  const p467Store = createOwnerStore(db)
  if (!p467Store.available) throw new Error('P467 夹具没能重建 mem_owner')
  db.p(`DROP TRIGGER IF EXISTS ${p467Trig}`).run()
  db.p(`CREATE TRIGGER ${p467Trig} BEFORE INSERT ON mem_owner BEGIN SELECT RAISE(ABORT, 'p467 owner unavailable'); END`).run()
  let p467 = null
  try {
    p467 = await eng.call(
      'memory_remember',
      {
        content: 'P467 私密炮台词：记账失败时绝不能静默留下 active 的私密条目。',
        level: 'fact',
        scope: 'private',
        keywords: ['P467私密炮台', 'p467'],
        importance: 2,
        project: 'share',
      },
      as('codex'),
    )
  } finally {
    db.p(`DROP TRIGGER IF EXISTS ${p467Trig}`).run()
  }
  const p467Id = p467?.value?.id ?? /id=([0-9a-z][0-9a-z-]{5,})/.exec(String(p467?.text ?? ''))?.[1] ?? ''
  const p467Row = p467Id ? db.p('SELECT status FROM fact WHERE id = ?').get(p467Id) : null
  const p467Owners = p467Id ? store.ownersOf([p467Id]) : new Map()
  const p467Merged = p467Id ? p467Owners.get(p467Id) ?? null : null
  const p467MainRows = p467Id ? Number(db.p('SELECT COUNT(*) AS n FROM mem_owner WHERE id = ?').get(p467Id)?.n ?? 0) : -1
  const p467LostRows = p467Id ? Number(db.p('SELECT COUNT(*) AS n FROM mem_owner_lost WHERE id = ?').get(p467Id)?.n ?? 0) : -1
  const p467SeenByB = await eng.call('memory_search', { query: 'P467私密炮台', k: 5 }, as('claude'))
  const p467SeenByBAll = await eng.call('memory_search', { query: 'P467私密炮台', status: 'all', k: 5 }, as('claude'))
  check(
    'P467a 归属记账失败时 private 新条自动归档，回执明确说没记上且不冒充成功',
    p467Id !== '' &&
      p467Row?.status === 'archived' &&
      p467Merged?.owner === 'codex' &&
      p467Merged?.scope === 'private' &&
      p467MainRows === 0 &&
      p467LostRows === 1 &&
      String(p467?.text ?? '').includes('私密归属这次没有记上') &&
      String(p467?.text ?? '').includes('自动标成 archived') &&
      !String(p467SeenByB?.text ?? '').includes('P467 私密炮台词') &&
      !String(p467SeenByBAll?.text ?? '').includes('P467 私密炮台词'),
    JSON.stringify({ id: p467Id, status: p467Row?.status, merged: p467Merged, mainRows: p467MainRows, lostRows: p467LostRows, text: String(p467?.text ?? '').slice(0, 220) }),
  )
  const p467Fix = p467Id
    ? await eng.call('memory_update', { id: p467Id, scope: 'private', status: 'active' }, as('codex'))
    : null
  const p467Fixed = p467Id ? store.ownersOf([p467Id]).get(p467Id) : null
  const p467RowFixed = p467Id ? db.p('SELECT status FROM fact WHERE id = ?').get(p467Id) : null
  check(
    'P467b 归属账恢复后，用 update 把该条改回 private 并设 active 可正常修复',
    p467Fixed?.owner === 'codex' &&
      p467Fixed?.scope === 'private' &&
      p467RowFixed?.status === 'active' &&
      String(p467Fix?.text ?? '').includes('已更新'),
    JSON.stringify({ owner: p467Fixed ?? null, status: p467RowFixed?.status, text: String(p467Fix?.text ?? '').slice(0, 160) }),
  )
}

// ── P536：短前缀不能当跨 agent private 存在性探针 ────────────────────────────
{
  const p536Key = 'P536私有前缀探针'
  const p536Bucket = () => Date.now().toString(36).padStart(9, '0').slice(0, 7)
  const p536Pause = new Int32Array(new SharedArrayBuffer(4))
  const p536Before = p536Bucket()
  while (p536Bucket() === p536Before) Atomics.wait(p536Pause, 0, 0, 25)
  const p536Wrote = await eng.call(
    'memory_remember',
    {
      content: 'P536 私有记录：这段正文只给 codex 看。',
      level: 'fact',
      scope: 'private',
      project: 'share',
      keywords: [p536Key, '私密边界', '短前缀'],
      importance: 2,
    },
    as('codex'),
  )
  const p536Id = p536Wrote.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(p536Wrote.text)?.[1] ?? ''
  const p536Short = p536Id.slice(0, 7)
  const p536AskBucket = p536Bucket()
  while (p536Bucket() === p536AskBucket) Atomics.wait(p536Pause, 0, 0, 25)
  const p536Ask = (guess) =>
    eng.call(
      'memory_remember',
      {
        content: `P536 尝试取代：${guess === p536Short ? '短前缀' : '无关前缀'}。`,
        level: 'fact',
        project: 'share',
        keywords: [`P536取代${guess}`, '私密边界', '取代探针'],
        importance: 1,
        supersedes: [guess],
      },
      as('claude'),
    )
  const p536Probe = await p536Ask(p536Short)
  const p536Control = await p536Ask('zzzzzz')
  const p536Exact = await p536Ask(p536Id)
  const p536Row = p536Id ? db.p('SELECT content, status FROM fact WHERE id = ?').get(p536Id) : null
  check(
    'P536a 短前缀不透露别人的 private：不可辨认为存在，也不改动原条',
    p536Id.length > 8 &&
      !String(p536Probe.text ?? '').includes('是另一个 agent 的 private 记忆') &&
      String(p536Probe.text ?? '').includes('没找到') &&
      String(p536Row?.status ?? '') === 'active' &&
      String(p536Row?.content ?? '').includes('只给 codex 看'),
    JSON.stringify({ id: p536Id, ask: p536Short, text: String(p536Probe.text ?? '').slice(0, 260), status: p536Row?.status }),
  )
  check(
    'P536b 无关前缀与已知私有短前缀不可区分（都为普通未找到）',
    String(p536Control.text ?? '').includes('没找到') &&
      !String(p536Control.text ?? '').includes('是另一个 agent 的 private 记忆') &&
      String(p536Control.text ?? '').includes('没有被改'),
    String(p536Control.text ?? '').slice(0, 240),
  )
  check(
    'P536c 拿完整 id 仍明确说明是别人的 private，保留权限提示',
    String(p536Exact.text ?? '').includes('是另一个 agent 的 private 记忆') &&
      String(p536Exact.text ?? '').includes('这次没有动它') &&
      String(p536Row?.status ?? '') === 'active',
    String(p536Exact.text ?? '').slice(0, 260),
  )
}

// ── P537：memory_update 的短前缀也不许命中别人的 private ─────────────────────
{
  const p537Key = 'P537私有更新前缀'
  const p537Bucket = () => Date.now().toString(36).padStart(9, '0').slice(0, 7)
  const p537Pause = new Int32Array(new SharedArrayBuffer(4))
  const p537Before = p537Bucket()
  while (p537Bucket() === p537Before) Atomics.wait(p537Pause, 0, 0, 25)
  const p537Seed = 'P537 私有原文：钥匙藏在第七片珊瑚后面。'
  const p537Wrote = await eng.call(
    'memory_remember',
    { content: p537Seed, level: 'fact', scope: 'private', project: 'share', keywords: [p537Key, '私密边界', '更新前缀'], importance: 2 },
    as('codex'),
  )
  const p537Id = p537Wrote.value?.id ?? /id\s*=\s*([0-9a-z][0-9a-z-]{5,})/.exec(p537Wrote.text)?.[1] ?? ''
  const p537Short = p537Id.slice(0, 7)
  const p537Rows = () => db.p('SELECT content, status, updated_at FROM fact WHERE id = ?').get(p537Id)
  const p537Revs = () => {
    try {
      return Number(db.p('SELECT COUNT(*) AS n FROM memory_revisions WHERE memory_id = ?').get(p537Id)?.n ?? 0)
    } catch {
      return 0
    }
  }
  const p537BeforeRow = p537Rows()
  const p537BeforeRevs = p537Revs()
  const p537Scope = await eng.call('memory_update', { id: p537Short, scope: 'private' }, as('claude'))
  const p537Unknown = await eng.call('memory_update', { id: 'zzzzzz', scope: 'private' }, as('claude'))
  const p537ScopeText = String(p537Scope.text ?? '')
  const p537UnknownText = String(p537Unknown.text ?? '')
  check(
    'P537a 更新别人的 private 时短前缀与不存在的前缀同回执，不泄露作者或当前可见范围',
    !p537ScopeText.includes('codex') &&
      !p537ScopeText.includes('已经是 private') &&
      p537ScopeText === p537UnknownText &&
      String(p537Rows()?.updated_at ?? '') === String(p537BeforeRow?.updated_at ?? ''),
    JSON.stringify({ id: p537Id, short: p537ScopeText.slice(0, 180), unknown: p537UnknownText.slice(0, 180) }),
  )
  const p537Patch = await eng.call(
    'memory_update',
    { id: p537Short, patch: [{ find: '钥匙藏在第七片珊瑚后面。', replace: '钥匙已经换成公开的贝壳。' }] },
    as('claude'),
  )
  const p537AfterRow = p537Rows()
  check(
    'P537b 短前缀局部修改不能读到或改动别人的 private，也不能留下版本底稿',
    String(p537AfterRow?.content ?? '') === p537Seed &&
      p537Revs() === p537BeforeRevs &&
      JSON.stringify(p537AfterRow) === JSON.stringify(p537BeforeRow) &&
      !String(p537Patch.text ?? '').includes('已更新') &&
      !String(p537Patch.text ?? '').includes('底稿'),
    JSON.stringify({ unchanged: String(p537AfterRow?.content ?? '') === p537Seed, revsBefore: p537BeforeRevs, revsAfter: p537Revs(), text: String(p537Patch.text ?? '').slice(0, 220) }),
  )
  const p537Exact = await eng.call('memory_update', { id: p537Id, append: 'P537 越权追加。' }, as('claude'))
  check(
    'P537c 完整 id 仍明确拒绝并说明是别人的 private，原条不动',
    String(p537Exact.text ?? '').includes('是另一个 agent 的 private 记忆') &&
      String(p537Rows()?.content ?? '') === p537Seed && p537Revs() === p537BeforeRevs,
    String(p537Exact.text ?? '').slice(0, 240),
  )
}

// ── P538：why 的正文目标和 compare 都不能用短前缀探测别人的 private ────────
{
  const p538Priv = 'p538why-00000000000000000000000001'
  const p538Pub = 'p538pub-00000000000000000000000001'
  const p538PrivText = 'P538 私有正文：真正的钥匙只交给作者。'
  const p538PubText = 'P538 公开正文：这只是用于解释的普通条目。'
  for (const [id, title, content] of [
    [p538Priv, 'P538 私密目标', p538PrivText],
    [p538Pub, 'P538 公开目标', p538PubText],
  ]) {
    db.insert({
      id,
      level: 'fact',
      title,
      content,
      project: 'p538',
      keywords: ['p538privacy'],
      importance: 2,
      status: 'active',
      created_at: Date.parse('2026-12-18T00:00:00.000Z'),
    })
  }
  store.record(p538Priv, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
  const p538Short = 'p538why'
  const p538Missing = 'q538why'
  const p538Normalize = (value) => String(value ?? '').replaceAll(p538Short, '<guess>').replaceAll(p538Missing, '<guess>')
  const p538ByShort = await eng.call('memory_admin', { action: 'why', id: p538Short }, as('claude'))
  const p538ByMissing = await eng.call('memory_admin', { action: 'why', id: p538Missing }, as('claude'))
  const p538ShortText = String(p538ByShort?.text ?? '')
  const p538MissingText = String(p538ByMissing?.text ?? '')
  check(
    'P538a why 的正文目标用 7 位前缀不暴露他人 private，回执与不存在前缀只差查询串',
    p538Normalize(p538ShortText) === p538Normalize(p538MissingText) &&
      !p538ShortText.includes(p538Priv) && !p538ShortText.includes('private 记忆') && !p538ShortText.includes(p538PrivText),
    JSON.stringify({ short: p538ShortText.slice(0, 190), missing: p538MissingText.slice(0, 190) }),
  )
  const p538ByExact = await eng.call('memory_admin', { action: 'why', id: p538Priv }, as('claude'))
  const p538ExactText = String(p538ByExact?.text ?? '')
  check(
    'P538b why 用完整 id 仍说明是别人的 private，不吐正文或版本沿革',
    p538ExactText.includes('private 记忆') && p538ExactText.includes('不给你看') &&
      !p538ExactText.includes(p538PrivText) && !p538ExactText.includes('版本沿革') && !p538ExactText.includes('同题冲突'),
    p538ExactText.slice(0, 240),
  )
  const p538CompareLine = (text) => String(text ?? '').split('\n').find((line) => line.includes('对比项')) ?? ''
  const p538ByCompare = await eng.call('memory_admin', { action: 'why', id: p538Pub, compare: p538Short }, as('claude'))
  const p538ByCompareMissing = await eng.call('memory_admin', { action: 'why', id: p538Pub, compare: p538Missing }, as('claude'))
  const p538CompareText = String(p538ByCompare?.text ?? '')
  const p538CompareMissingText = String(p538ByCompareMissing?.text ?? '')
  const p538Line = p538CompareLine(p538CompareText)
  const p538MissingLine = p538CompareLine(p538CompareMissingText)
  check(
    'P538c compare 用短前缀不探测他人 private，与不存在的前缀同口径，正常条目仍可解释',
    p538Line !== '' && p538Normalize(p538Line) === p538Normalize(p538MissingLine) &&
      !p538CompareText.includes(p538Priv) && !p538Line.includes('另一个 agent 的 private 记忆') &&
      p538CompareText.includes(p538PubText) && !p538CompareText.includes(p538PrivText),
    JSON.stringify({ line: p538Line.slice(0, 180), missing: p538MissingLine.slice(0, 180), normal: p538CompareText.includes(p538PubText) }),
  )
}

// ── P539：自己的可见便签不能靠取代标记的短ID探测别人的 private ──────────────
{
  const p539Priv = 'p539hid-00000000000000000000000001'
  const p539Own = 'p539own-00000000000000000000000001'
  const p539Pub = 'p539pub-00000000000000000000000001'
  const p539Head = 'P539 可见接手者的开头。'
  const p539Seed = (guess) => `P539 自己的可见便签。\n（已被取代：${guess}「随手写的开头」，2026-12-18）`
  db.insert({
    id: p539Priv, level: 'fact', title: 'P539 私有接手者', content: 'P539 私有正文，只有 codex 能看。',
    project: 'p539', keywords: ['p539chain'], importance: 2, status: 'active', created_at: Date.parse('2026-12-18T00:00:00.000Z'),
  })
  store.record(p539Priv, { owner: 'codex', scope: 'private', visibility: 'private', level: 'fact' })
  db.insert({
    id: p539Pub, level: 'fact', title: 'P539 公开接手者', content: p539Head,
    project: 'p539', keywords: ['p539chain'], importance: 2, status: 'active', created_at: Date.parse('2026-12-18T00:00:01.000Z'),
  })
  const p539Short = 'p539hid'
  const p539Missing = 'q539hid'
  db.insert({
    id: p539Own, level: 'fact', title: 'P539 自己的可见便签', content: p539Seed(p539Missing),
    project: 'p539', keywords: ['p539chain'], importance: 2, status: 'active', created_at: Date.parse('2026-12-18T00:00:02.000Z'),
  })
  const setOwn = (guess) => db.update('fact', p539Own, { content: p539Seed(guess) })
  const normalize539 = (value) => String(value ?? '').replaceAll(p539Short, '<guess>').replaceAll(p539Missing, '<guess>')
  const p539ByMissing = await eng.call('memory_read', { id: p539Own, neighbors: 0 }, as('claude'))
  setOwn(p539Short)
  const p539ByShort = await eng.call('memory_read', { id: p539Own, neighbors: 0 }, as('claude'))
  const p539ShortText = String(p539ByShort?.text ?? '')
  const p539MissingText = String(p539ByMissing?.text ?? '')
  check(
    'P539a 便签取代标记的短前缀不暴露他人 private，与不存在前缀只差原查询串',
    p539ShortText.includes('不在库里') && normalize539(p539ShortText) === normalize539(p539MissingText) &&
      !p539ShortText.includes(p539Priv) && !p539ShortText.includes('别人的 private') && !p539ShortText.includes('只有 codex 能看'),
    JSON.stringify({ short: p539ShortText.slice(-250), missing: p539MissingText.slice(-250) }),
  )
  setOwn(p539Priv)
  const p539Exact = await eng.call('memory_read', { id: p539Own, neighbors: 0 }, as('claude'))
  const p539ExactText = String(p539Exact?.text ?? '')
  check(
    'P539b 完整私有ID仍明确提示接手者在别人的 private 里，且不吐正文',
    p539ExactText.includes('别人的 private 里') && !p539ExactText.includes('只有 codex 能看'),
    p539ExactText.slice(-250),
  )
  setOwn(p539Pub)
  const p539Normal = await eng.call('memory_read', { id: p539Own, neighbors: 0 }, as('claude'))
  const p539NormalText = String(p539Normal?.text ?? '')
  check(
    'P539c 可见接手者仍正常认出，谱系提示未被收紧破坏',
    p539NormalText.includes('已被人接手：p539pub-') && !p539NormalText.includes('认不出') && !p539NormalText.includes('不在库里'),
    p539NormalText.slice(-250),
  )
}

console.log(`\n${pass} PASS / ${fail} FAIL`)
await eng.close()
process.exit(fail === 0 ? 0 : 1)
