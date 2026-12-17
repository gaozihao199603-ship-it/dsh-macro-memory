/**
 * 探针：信任门不许把「别人带来的库」当成「本机新建」（0.65.0-dev · P25）。
 *
 * #64 的护栏是：工作区里自带的外部记忆库不读不写。core 的 auto 策略负责在
 * CLI / MCP 场景把这堵墙立起来。以前的判据把 `memory.db` 也算成「本插件产物」，
 * 于是 clone 一个自带 `.dsh-meow/memory.db` 的仓库会被自动信任——墙就漏了。
 *
 * meow 自己的口径不同：它只在「这次 open() 真的新建了库」时写 created-empty
 * （vendor/meow-memory/lib/index.js:1560 `if (creating)`）。这组判据钉住 core 与它对齐：
 * 库文件已经存在就不猜，要人显式 trust。
 */
import { root } from './_root.mjs'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const mod = (p) => import(pathToFileURL(join(root, p)).href)
const trust = await mod('lib/core/trust.js')

let pass = 0
let fail = 0
const bad = []
function ok(name, cond, detail) {
  if (cond) {
    pass++
    console.log('PASS ' + name + (detail ? '  ' + detail : ''))
  } else {
    fail++
    bad.push(name + (detail ? '  ' + detail : ''))
    console.log('FAIL ' + name + (detail ? '  ' + detail : ''))
  }
}

const base = mkdtempSync(join(tmpdir(), 'probe-trust-'))
const home = join(base, 'home')
mkdirSync(home, { recursive: true })
const ws = (name) => {
  const d = join(base, name)
  mkdirSync(d, { recursive: true })
  return d
}

try {
  // T1：库目录不存在 → 本机新建，自动信任并落盘
  const a = ws('empty')
  const g1 = trust.ensureTrust({ workspace: a, homeDir: home })
  ok('T1 空工作区自动信任', g1.trusted === true && g1.reason === 'created-empty', String(g1.reason))
  ok('T1b 信任记录落盘', existsSync(trust.markerPathOf(a, home)) === true)
  const g1b = trust.ensureTrust({ workspace: a, homeDir: home })
  ok('T1c 第二次认 marker，不重复写', g1b.trusted === true && g1b.reason === 'marker', String(g1b.reason))

  // T2：库里已经有 memory.db（模拟别人提交进仓库带过来）→ 不信任，也不偷偷写 marker
  const b = ws('cloned')
  mkdirSync(join(b, '.dsh-meow'), { recursive: true })
  writeFileSync(join(b, '.dsh-meow', 'memory.db'), 'SQLite format 3\u0000 fake payload')
  const g2 = trust.ensureTrust({ workspace: b, homeDir: home })
  ok('T2 已有记忆库不自动信任', g2.trusted === false && g2.reason === 'external-db', String(g2.reason))
  ok('T2b 没有顺手写信任记录', existsSync(trust.markerPathOf(b, home)) === false)
  ok('T2c 回执带上库文件名', Array.isArray(g2.leftovers) && g2.leftovers.includes('memory.db'), JSON.stringify(g2.leftovers))

  // T3：人显式选 always 时仍然放行
  const g3 = trust.ensureTrust({ workspace: b, homeDir: home, policy: 'always' })
  ok('T3 policy=always 仍可显式信任', g3.trusted === true && g3.reason === 'policy-always', String(g3.reason))

  // T4：只有本插件自己的产物、没有库文件 → 仍算本机新建
  const c = ws('only-artifacts')
  mkdirSync(join(c, '.dsh-meow'), { recursive: true })
  writeFileSync(join(c, '.dsh-meow', 'dream-debug.log'), 'x')
  writeFileSync(join(c, '.dsh-meow', 'sessions'), '')
  const g4 = trust.ensureTrust({ workspace: c, homeDir: home })
  ok('T4 只有产物仍算本机新建', g4.trusted === true && g4.reason === 'created-empty', String(g4.reason))

  // T5：外来文件照旧判 external
  const d = ws('foreign')
  mkdirSync(join(d, '.dsh-meow'), { recursive: true })
  writeFileSync(join(d, '.dsh-meow', 'notes.txt'), 'x')
  const g5 = trust.ensureTrust({ workspace: d, homeDir: home })
  ok('T5 外来文件判 external', g5.trusted === false && g5.reason === 'external' && g5.leftovers.includes('notes.txt'), String(g5.reason))

  // T6：projectDir 不许逃出工作区
  const g6 = trust.ensureTrust({ workspace: d, homeDir: home, projectDir: '../../etc' })
  ok('T6 projectDir 不许 ..', g6.trusted === false && g6.reason === 'invalid-project-dir', String(g6.reason))

  // T7：同一目录的两种字面只对应一份信任
  const e = ws('norm')
  trust.trustWorkspace(e, { homeDir: home })
  ok('T7 路径归一只有一份信任', trust.markerPathOf(e, home) === trust.markerPathOf(e.replace(/\\/g, '/') + '/./', home))

  // [local-patch 2026-12-17 P482] 同一工作区并发 trustWorkspace 不能共用同一个 .tmp：
  // 在首次写临时文件时同步重入第二次 trustWorkspace，复现两个写者检查后互相踩文件。
  {
    const fsDefault = (await import('node:fs')).default
    const origWrite = fsDefault.writeFileSync
    let active = false
    let innerOk = false
    const raceWs = ws('trust-race')
    fsDefault.writeFileSync = function (file, data, opts) {
      const r = origWrite.call(fsDefault, file, data, opts)
      if (!active && String(file).includes('.json.') && String(file).endsWith('.tmp')) {
        active = true
        try {
          innerOk = trust.trustWorkspace(raceWs, { homeDir: home, source: 'inner-race' })
        } finally {
          active = false
        }
      }
      return r
    }
    let outerOk = false
    let outerErr = ''
    try {
      outerOk = trust.trustWorkspace(raceWs, { homeDir: home, source: 'outer-race' })
    } catch (err) {
      outerErr = String(err?.code ?? err?.message ?? err)
    } finally {
      fsDefault.writeFileSync = origWrite
    }
    const marker = trust.readTrustMarker(raceWs, home)
    ok(
      'T7b 并发 trustWorkspace 不撞同一个临时文件',
      innerOk === true && outerOk === true && marker?.trustedSource === 'outer-race',
      JSON.stringify({ innerOk, outerOk, outerErr, source: marker?.trustedSource ?? null }),
    )
  }

  // T8：引擎集成——库文件已存在时写入被拒，正文说清为什么
  // 用独立目录：T3 已经把 b 显式信任过了，拿它测不出自动信任的边界。
  const f = ws('cloned-engine')
  mkdirSync(join(f, '.dsh-meow'), { recursive: true })
  writeFileSync(join(f, '.dsh-meow', 'memory.db'), 'SQLite format 3\u0000 fake payload')
  const engine = await mod('lib/core/engine.js')
  const eng = await engine.createMacroEngine({ dataDir: join(base, 'data'), homeDir: home, withNebula: false })
  try {
    const got = await eng.call('memory_remember', { content: '不该写进去', project: '探针', keywords: ['信任'], importance: 2 }, { cwd: f, agentId: 'probe', sessionId: 'probe' })
    ok('T8 引擎拒绝写外来库', got.refused === true && /目录里已经有一个记忆库/.test(got.text), String(got.text).split('\n')[0])
    ok('T8b 拒绝时没建库文件', existsSync(join(f, '.dsh-meow', 'memory.db-wal')) === false)
  } finally {
    await eng.close().catch(() => {})
  }

  // [local-patch 2026-12-17 P521] 版本门先只读探测，拒绝前不许建表或迁移；坏库 fail-closed。
  const eng521 = await (await mod('lib/core/engine.js')).createMacroEngine({ dataDir: join(base, 'data-521'), homeDir: home, withNebula: false })
  try {
    const ws521 = ws('schema-readonly')
    mkdirSync(join(ws521, '.dsh-meow'), { recursive: true })
    const dbFile521 = join(ws521, '.dsh-meow', 'memory.db')
    const raw521 = new DatabaseSync(dbFile521)
    raw521.exec("CREATE TABLE kept_p521(key TEXT); INSERT INTO kept_p521 VALUES ('keep'); PRAGMA user_version = 99")
    raw521.close()
    const before521 = createHash('sha256').update(readFileSync(dbFile521)).digest('hex')
    const state521 = eng521.schemaState(ws521)
    const after521 = createHash('sha256').update(readFileSync(dbFile521)).digest('hex')
    ok('P521 v99 探测只读且报 db-newer', state521.checked === true && state521.readOnly === true && state521.reason === 'db-newer' && state521.dbVersion === 99, JSON.stringify({ readOnly: state521.readOnly, reason: state521.reason }))
    ok('P521 探测不改库字节', before521 === after521, `${before521.slice(0, 12)} → ${after521.slice(0, 12)}`)

    const bad521 = ws('schema-unreadable')
    mkdirSync(join(bad521, '.dsh-meow'), { recursive: true })
    const badFile521 = join(bad521, '.dsh-meow', 'memory.db')
    writeFileSync(badFile521, 'SQLite format 3\u0000 fake payload')
    const badState521 = eng521.schemaState(bad521)
    ok('P521 坏库版本门 fail-closed', badState521.checked === true && badState521.readOnly === true && badState521.reason === 'unreadable', JSON.stringify({ checked: badState521.checked, readOnly: badState521.readOnly, reason: badState521.reason }))
    eng521.trust(bad521)
    const badWrite521 = await eng521.call('memory_remember', { content: '坏库不该写', project: '探针', keywords: ['版本门'], importance: 1 }, { cwd: bad521, agentId: 'probe', sessionId: 'probe' })
    ok('P521 坏库在校验阶段拒绝读写', badWrite521.refused === true && badWrite521.schema?.reason === 'unreadable' && /读不出来/.test(badWrite521.text) && readFileSync(badFile521, 'utf8') === 'SQLite format 3\u0000 fake payload', badWrite521.text.split('\n')[0])
  } finally {
    await eng521.close().catch(() => {})
  }

  // [local-patch 2026-12-17 P522] ambient/census/migrate 也必须先过信任与版本门；
  // 未信任的克隆库、以及比适配层新的库，不能经这些旁路读正文、写归属表或改版本号。
  const dirStamp522 = (dir) => {
    try {
      return readdirSync(dir).filter((name) => !name.endsWith('-shm') && !name.endsWith('-wal')).sort().map((name) => {
        const p = join(dir, name)
        try {
          return `${name}:${createHash('sha256').update(readFileSync(p)).digest('hex')}`
        } catch {
          return name
        }
      }).join('|')
    } catch (err) {
      return `unreadable:${err?.message ?? err}`
    }
  }
  let eng522 = null
  try {
    const source522 = ws('p522-source')
    const builder522 = await (await mod('lib/core/engine.js')).createMacroEngine({ dataDir: join(base, 'data-522-build'), homeDir: home, withNebula: false, meow: { autoMigrate: false } })
    builder522.trust(source522)
    const made522 = await builder522.call('memory_remember', { content: 'P522-CLONE-SECRET ambient 不该从克隆库漏出', level: 'fact', scope: 'workspace', project: 'p522', keywords: ['p522', 'clone', 'trust'], importance: 2 }, { cwd: source522, agentId: 'owner522', sessionId: 's522' })
    await builder522.close()
    eng522 = await (await mod('lib/core/engine.js')).createMacroEngine({ dataDir: join(base, 'data-522'), homeDir: home, withNebula: false, meow: { autoMigrate: false } })
    const clone522 = ws('p522-untrusted')
    cpSync(join(source522, '.dsh-meow'), join(clone522, '.dsh-meow'), { recursive: true })
    const cloneDir522 = join(clone522, '.dsh-meow')
    const before522 = dirStamp522(cloneDir522)
    const ambUntrusted522 = eng522.ambient({ cwd: clone522, agentId: 'viewer522' })
    ok('P522a 未信任库 ambient 拒绝且不泄漏正文', made522?.refused !== true && ambUntrusted522.refused === true && ambUntrusted522.text === '' && /信任/.test(String(ambUntrusted522.why ?? '')) && !JSON.stringify(ambUntrusted522).includes('P522-CLONE-SECRET'), JSON.stringify({ refused: ambUntrusted522.refused, text: String(ambUntrusted522.text ?? '').slice(0, 40), why: String(ambUntrusted522.why ?? '').slice(0, 40) }))
    const cenUntrusted522 = eng522.census(clone522)
    ok('P522b 未信任库 census 拒绝且不出归属账', cenUntrusted522.refused === true && cenUntrusted522.total === 0 && Array.isArray(cenUntrusted522.agents) && cenUntrusted522.agents.length === 0 && !JSON.stringify(cenUntrusted522).includes('owner522'), JSON.stringify({ refused: cenUntrusted522.refused, total: cenUntrusted522.total, agents: cenUntrusted522.agents }))
    const dryUntrusted522 = eng522.migrateSchema(clone522, { dryRun: true })
    const migUntrusted522 = eng522.migrateSchema(clone522, {})
    const after522 = dirStamp522(cloneDir522)
    ok('P522c dry-run 只报将写入的版本', dryUntrusted522.ok === true && dryUntrusted522.reason === 'would-stamp', JSON.stringify({ ok: dryUntrusted522.ok, reason: dryUntrusted522.reason }))
    ok('P522d 未信任 migrate 拒绝盖版本章', migUntrusted522.ok === false && migUntrusted522.reason === 'untrusted' && /信任/.test(String(migUntrusted522.why ?? '')), JSON.stringify({ ok: migUntrusted522.ok, reason: migUntrusted522.reason }))
    const watcher522 = new DatabaseSync(join(cloneDir522, 'memory.db'), { readOnly: true })
    const versionAfter522 = watcher522.prepare('PRAGMA user_version').get()?.user_version
    watcher522.close()
    const wal522 = existsSync(join(cloneDir522, 'memory.db-wal')) ? readFileSync(join(cloneDir522, 'memory.db-wal')).length : 0
    ok('P522e 上述旁路调用不改库字节、不落版本号、不留备份，WAL 为空', before522 === after522 && versionAfter522 === 0 && wal522 === 0 && !readdirSync(cloneDir522).some((n) => n.includes('.bak-')), JSON.stringify({ same: before522 === after522, versionAfter522, wal522, files: readdirSync(cloneDir522) }))

    const newer522 = ws('p522-newer')
    mkdirSync(join(newer522, '.dsh-meow'), { recursive: true })
    const newerDir522 = join(newer522, '.dsh-meow')
    const newerDb522 = join(newerDir522, 'memory.db')
    const raw522 = new DatabaseSync(newerDb522)
    raw522.exec("CREATE TABLE kept_p522(key TEXT); INSERT INTO kept_p522 VALUES ('keep'); PRAGMA user_version = 99")
    raw522.close()
    eng522.trust(newer522)
    const newerBefore522 = dirStamp522(newerDir522)
    const ambNewer522 = eng522.ambient({ cwd: newer522, agentId: 'viewer522' })
    const cenNewer522 = eng522.census(newer522)
    const dryNewer522 = eng522.migrateSchema(newer522, { dryRun: true })
    const newerAfter522 = dirStamp522(newerDir522)
    ok('P522f 未来库 ambient 被版本门拦下，不碰库', ambNewer522.refused === true && ambNewer522.text === '' && ambNewer522.schema?.reason === 'db-newer' && /v99|只读|不猜/.test(String(ambNewer522.why ?? '')), JSON.stringify({ refused: ambNewer522.refused, schema: ambNewer522.schema, why: String(ambNewer522.why ?? '').slice(0, 50) }))
    ok('P522g 未来库 census 被版本门拦下，不出账', cenNewer522.refused === true && cenNewer522.reason === 'db-newer' && cenNewer522.total === 0 && Array.isArray(cenNewer522.agents) && cenNewer522.agents.length === 0, JSON.stringify({ refused: cenNewer522.refused, reason: cenNewer522.reason, total: cenNewer522.total }))
    ok('P522h 未来库 migrate dry-run 只读探测、不建表也不改字节', dryNewer522.ok === false && dryNewer522.reason === 'db-newer' && dryNewer522.from === 99 && newerBefore522 === newerAfter522 && readdirSync(newerDir522).join(',') === 'memory.db', JSON.stringify({ ok: dryNewer522.ok, reason: dryNewer522.reason, files: readdirSync(newerDir522) }))
  } finally {
    await eng522?.close().catch(() => {})
  }

  // T9：未信任工作区的提示必须要求模型对用户可见地说明 /meow-trust，不能只写「无需回复」
  const zhNotice = readFileSync(join(root, 'vendor/meow-memory/lib/prompts/zh/external-memory-notice.md'), 'utf8')
  ok('T9 中文提示要求首条回复告诉用户', zhNotice.includes('/meow-trust') && zhNotice.includes('第一条回复') && zhNotice.includes('告诉用户') && zhNotice.includes('无需记忆'))
  ok('T9b 中文提示不再说无需回复', !/无需回复/.test(zhNotice))

  const enNotice = readFileSync(join(root, 'vendor/meow-memory/lib/prompts/en/external-memory-notice.md'), 'utf8')
  ok('T10 英文提示要求首条回复告诉用户', enNotice.includes('/meow-trust') && enNotice.includes('first reply') && enNotice.includes('must tell the user') && enNotice.includes('no memory needed'))
  ok('T10b 英文提示不再说 needs no reply', !/needs no reply/i.test(enNotice))

  const ptNotice = readFileSync(join(root, 'vendor/meow-memory/lib/prompts/pt-br/external-memory-notice.md'), 'utf8')
  ok('T11 葡语提示要求首条回复告诉用户', ptNotice.includes('/meow-trust') && ptNotice.includes('primeira resposta') && ptNotice.includes('deve dizer ao usuário') && ptNotice.includes('无需记忆'))
  ok('T11b 葡语提示不再说 não exige resposta', !/não exige resposta/i.test(ptNotice))

  // [local-patch 2026-12-17 P483] vendor meow 的 writeMarker 也不能共用固定 .tmp：
  // 它在首次写临时文件时同步重入第二次 trustWorkspace，复现两个写者互相踩文件。
  {
    const fsDefault = (await import('node:fs')).default
    const origWrite = fsDefault.writeFileSync
    const homeVendor = join(base, 'vendor-home')
    const raceWs = ws('vendor-trust-race')
    let meow = null
    let active = false
    let innerOk = false
    fsDefault.writeFileSync = function (file, data, opts) {
      const r = origWrite.call(fsDefault, file, data, opts)
      if (
        meow &&
        !active &&
        String(file).includes('trusted-workspaces') &&
        String(file).includes('.json.') &&
        String(file).endsWith('.tmp')
      ) {
        active = true
        try {
          innerOk = meow.trustWorkspace(raceWs, 'inner-vendor-race')
        } finally {
          active = false
        }
      }
      return r
    }
    syncBuiltinESMExports()
    let outerOk = false
    let outerErr = ''
    try {
      meow = await mod('vendor/meow-memory/lib/index.js')
      meow.enableWorkspaceTrust(homeVendor)
      outerOk = meow.trustWorkspace(raceWs, 'outer-vendor-race')
    } catch (err) {
      outerErr = String(err?.code ?? err?.message ?? err)
    } finally {
      fsDefault.writeFileSync = origWrite
      syncBuiltinESMExports()
      try { meow?.disableWorkspaceTrust() } catch {}
    }
    const key = createHash('sha256')
      .update(raceWs.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase())
      .digest('hex')
    let marker = null
    try {
      marker = JSON.parse(readFileSync(join(homeVendor, 'trusted-workspaces', `${key}.json`), 'utf8'))
    } catch {}
    ok(
      'T12 vendor meow 并发 trustWorkspace 不撞同一个临时文件',
      innerOk === true && outerOk === true && marker?.trustedSource === 'outer-vendor-race',
      JSON.stringify({ innerOk, outerOk, outerErr, source: marker?.trustedSource ?? null }),
    )
  }
} finally {
  try {
    rmSync(base, { recursive: true, force: true, maxRetries: 5 })
  } catch {}
}

console.log('---')
console.log(fail === 0 ? `probe-trust: ${pass} 项判据全部通过` : `${pass} PASS / ${fail} FAIL`)
if (fail > 0) {
  for (const b of bad) console.log('  · ' + b)
  process.exitCode = 1
}
