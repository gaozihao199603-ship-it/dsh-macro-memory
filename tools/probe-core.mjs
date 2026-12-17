/**
 * 验收：core 层（不依赖 DSH 的那半）真的能独立跑，并且与 DSH 侧共用同一份库。
 *
 * 这一支检的是「0.8.0 全 agent 适配」的地基，全部在临时目录里做，不碰真实库：
 *   C0 五个文件在位（engine / paths / trust / mini-host / config）
 *   C1 装配就绪：ready.meow && ready.nebula，融合层收下 17 个子工具
 *   C2 闭环：remember 写入 → search 命中 → read 读回原文
 *   C3 库位置：workspace 库落在 <ws>/.dsh-meow/memory.db（与 DSH 同一位置），dataDir 里没有库
 *   C4 信任门：陌生库（目录里有别人的文件）auto 策略拒绝写；trust 之后能写
 *   C5 注入：L0 ≤ 1,300 字符，且含 memory_remember（模型要知道有这工具）
 *   C6 MCP：initialize 回协议版本、tools/list 8 个、未知方法 -32601、坏 JSON -32700
 *   C7 CLI：--help 退出 0 且列出 mcp 子命令
 *   C8 平台：dataDir 三分支（Windows / macOS / Linux）与 MACRO_MEMORY_HOME 覆盖各自正确
 *   C9 关闭：close 之后引擎不再工作（不留后台句柄）
 *   C10 全局库同源：装了 DSH 就落 <DSH_HOME>/storages/meow-memory，没装退 ~/.dsh-meow
 *   C11 裸包：把运行面复制到一个没有 node_modules 的目录，仍能装配（vendor 自足 + compat 层）
 *   C12 npx 口径：文档里的命令必须能真的被执行（包名 ≠ bin 名这坑只踩一次）
 *   C13 库版本门：库 schema 比适配层新 → 只读并说清出路；v0 老库 migrate 到 v1 照旧能写
 *
 * 用法：node tools/probe-core.mjs
 */
import { execFileSync, spawn } from 'node:child_process'
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PassThrough } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'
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

const tmp = mkdtempSync(join(tmpdir(), 'macro-core-'))
const wsA = join(tmp, 'ws-a')
const wsB = join(tmp, 'ws-b')
const home = join(tmp, 'home')
const dataDir = join(tmp, 'data')
for (const d of [wsA, wsB, home, dataDir]) mkdirSync(d, { recursive: true })

/**
 * 关键隔离：meow 的 `switchHomeDir()` 在全局目录被换成另一个空目录时，会把旧库
 * copy/rename 过去，并**把指针文件写进 `<DSH_HOME>/storages/meow-memory-home.json`**。
 * 本支为了测「全局库与 workspace 库分离」必须换一个临时 home——不隔离 DSH_HOME 的话，
 * 跑一次自检就把宿主真实的全局库指针改到临时目录（temp 一删，宿主就找不到库了）。
 * 所以在本进程内把 DSH_HOME 指到临时目录：指针落在那儿，随 temp 一起消失。
 */
process.env.DSH_HOME = join(tmp, 'dsh-home')
// 再把「当前全局目录」指到本支的临时 home：`switchHomeDir()` 在目标 ≠ 当前目录时
// 会从旧目录复制一份过来（并在 stderr 留一条 warn）。指针一写，两边一致，迁移不发生，
// 探针输出就干净了——顺手也证明「指针文件就是唯一真相」。
mkdirSync(join(process.env.DSH_HOME, 'storages'), { recursive: true })
// [0.28.1] 统一护栏：DSH_HOME 不是临时目录就抛错，不再静默改生产指针。
writeHomePointer(home)

// ── C0 文件在位 ────────────────────────────────────────────────
const files = [
  'lib/core/engine.js',
  'lib/core/paths.js',
  'lib/core/trust.js',
  'lib/core/mini-host.js',
  'lib/core/config.js',
  'lib/core/migrate.js',
  'lib/core/fence.js',
  'lib/core/agents-file.js',
  'lib/mcp/server.js',
  'bin/macro-memory.mjs',
]
const missing = files.filter((f) => !existsSync(join(root, f)))
check('C0 core 十个文件在位（engine/paths/trust/mini-host/config/migrate/fence/agents-file/mcp/cli）', missing.length === 0, missing.join(',') || '全在')

/** C8 平台：纯函数，先测（与装配无关） */
{
  const { defaultDataDir } = await mod('lib/core/paths.js')
  const win = defaultDataDir({ platform: 'win32', env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, home: 'C:\\Users\\u' })
  const mac = defaultDataDir({ platform: 'darwin', env: {}, home: '/Users/u' })
  const linux = defaultDataDir({ platform: 'linux', env: {}, home: '/home/u' })
  const override = defaultDataDir({ platform: 'linux', env: { MACRO_MEMORY_HOME: '/opt/mm' }, home: '/home/u' })
  const ok = win.replace(/\\/g, '/').endsWith('AppData/Roaming/macro-memory') &&
    mac === '/Users/u/Library/Application Support/macro-memory' &&
    linux === '/home/u/.local/share/macro-memory' &&
    override === '/opt/mm'
  check('C8 dataDir 三分支 + MACRO_MEMORY_HOME 覆盖（Windows 用 %APPDATA%）', ok, `${win} | ${mac} | ${linux}`)
}

/**
 * C10 全局库同源：装了 DSH 的机器上，core 的缺省全局库必须落在
 * `<DSH_HOME>/storages/meow-memory`（DSH 侧 meow 用的就是这份），而不是 `~/.dsh-meow`——
 * 两个都叫「全局库」但内容不同，「一份真身」在全局层就断了。
 */
{
  const { detectHomeDir } = await mod('lib/core/paths.js')
  const withStorage = detectHomeDir({
    platform: 'win32',
    env: { DSH_HOME: 'C:\\dsh' },
    home: 'C:\\Users\\u',
    exists: (p) => p.replace(/\\/g, '/').toLowerCase().includes('storages/meow-memory'),
  })
  const onlyLegacy = detectHomeDir({
    platform: 'win32',
    env: { DSH_HOME: 'C:\\dsh' },
    home: 'C:\\Users\\u',
    exists: (p) => p.replace(/\\/g, '/').toLowerCase().endsWith('.dsh-meow'),
  })
  const neither = detectHomeDir({
    platform: 'win32',
    env: { DSH_HOME: 'C:\\dsh' },
    home: 'C:\\Users\\u',
    exists: () => false,
  })
  check('C10 有 DSH storages 时全局库与 DSH 同源', withStorage.replace(/\\/g, '/').toLowerCase() === 'c:/dsh/storages/meow-memory', withStorage)
  check('C10 没有 DSH storages 时退 meow 的 ~/.dsh-meow', onlyLegacy.replace(/\\/g, '/').toLowerCase() === 'c:/users/u/.dsh-meow', onlyLegacy)
  check('C10 两个都没建时优先 DSH 位置（装 DSH 是主流路径）', neither.replace(/\\/g, '/').toLowerCase() === 'c:/dsh/storages/meow-memory', neither)
}

// ── 装引擎（服务都挂上） ─────────────────────────────────────
const { createMacroEngine } = await mod('lib/core/engine.js')
const eng = await createMacroEngine({ dataDir, homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false } })

check('C1 装配就绪：meow 与 nebula 两边都挂上', eng.ready.meow === true && eng.ready.nebula === true, JSON.stringify(eng.ready))
check('C1 融合层收下 17 个子工具（nebula 9 + meow 8）', eng.stats().captured === 17, String(eng.stats().captured))
check('C1 对外只有 10 个 memory_* 工具', eng.tools.length === 10 && eng.tools.every((t) => t.name.startsWith('memory_')), eng.tools.map((t) => t.name).join(','))

const exec = { cwd: wsA, agentId: 'probe', sessionId: 'probe-1' }

// ── C2 闭环 ─────────────────────────────────────────────────
const wrote = await eng.call('memory_remember', {
  content: '探针：预发库只读，改数据走主库（core 闭环用）',
  project: '探针',
  keywords: ['预发', '只读', '主库', '探针'],
  importance: 2,
  level: 'fact',
}, exec)
// 回执自 0.9.0 起印**完整** id（`<base36 时间戳>-<26 位 hex>`），所以这里要放连字符进来：
// 只取 8 位前缀的话，同一 36 ms 窗口里连写两条就会拿到同一个字符串（Linux CI 上真撞过）。
const id = /id=([0-9a-z][0-9a-z-]{5,})/.exec(wrote.text)?.[1] ?? ''
check('C2 remember 写入成功并回 id', wrote.refused !== true && id.length > 0, id || wrote.text.slice(0, 60))

const found = await eng.call('memory_search', { query: '预发库 只读', budget: 300 }, exec)
check('C2 search 能命中刚写的那条', found.text.includes('预发库只读') && found.text.includes(id), id)

const read = await eng.call('memory_read', { id, neighbors: 0 }, exec)
check('C2 read 读回原文（一字不改）', read.text.includes('预发库只读，改数据走主库'), read.text.split('\n')[0])

// ── C17 截断按码点切：半个 emoji 不许出现在回执里 ────────────────────────────
{
  // [2026-12-13 P26] content_max=60 时，第 60 个 UTF-16 单元正好是 😀 的高位代理：
  // 按 s.slice(0,60) 切会留下半个字符，渲染成 \uFFFD。
  const emojiBody = `${'A'.repeat(59)}😀后面还有尾巴，这条只验截断边界`
  const wroteEmoji = await eng.call('memory_remember', {
    content: emojiBody,
    project: '探针',
    keywords: ['截断边界', 'emoji'],
    importance: 1,
    level: 'fact',
  }, exec)
  const searched = await eng.call('memory_search', { query: '截断边界', content_max: 60, expand: false, budget: 0 }, exec)
  const loneHigh = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(searched.text)
  const loneLow = /(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(searched.text)
  check('C17 content_max 截断不劈开代理对（不出现半个 emoji）',
    wroteEmoji.refused !== true && !loneHigh && !loneLow && !searched.text.includes('\uFFFD'),
    `high=${loneHigh} low=${loneLow} fffd=${searched.text.includes('\uFFFD')}`)
  const meowSrc = readFileSync(join(root, 'vendor', 'meow-memory', 'lib', 'index.js'), 'utf8')
  check('C17b 搜索截断与注入截断都走同一把码点安全的刀',
    meowSrc.includes('function safeCut(text, cap)')
    && meowSrc.includes('safeCut(h.content, contentMax)')
    && !meowSrc.includes('h.content.slice(0, contentMax)'),
    '')
}

// ── C18 importance 与关键词的边界：越界夹住、并且回执要交代 ─────────────────
{
  // [2026-12-13 P28] 真库里 importance 一直只有 1–4、关键词十几条；写入侧却既不夹范围也不设条数上限，
  // 一条 importance=99 会长期压住整个榜。这里验「夹住了」和「夹过的地方说了」。
  const many = Array.from({ length: 30 }, (_, i) => `边界词${i}`)
  const big = await eng.call('memory_remember', {
    content: '探针：重要度给 99、关键词给 30 个，看落库是不是按 1–4 与 24 条上限收',
    project: '探针',
    keywords: many,
    importance: 99,
    level: 'fact',
  }, exec)
  const bigId = /id=([0-9a-z][0-9a-z-]{5,})/.exec(big.text)?.[1] ?? ''
  const { MemoryDb } = await mod('vendor/meow-memory/lib/index.js')
  const ldb = new MemoryDb(join(wsA, '.dsh-meow', 'memory.db'))
  const row = ldb.findById(bigId)?.row
  const kws = String(row?.keywords ?? '').split(',').filter(Boolean)
  check('C18 importance 越界夹到 1–4（给 99 落库是 4）', row?.importance === 4, `importance=${row?.importance}`)
  check('C18 关键词给 30 个只留前 24 个（与合并侧同一上限）',
    kws.length === 24 && kws[0] === '边界词0' && kws[23] === '边界词23',
    `${kws.length} 条：${kws[0]}…${kws[kws.length - 1]}`)
  check('C18 两处被夹都在回执里交代（不说等于偷改）',
    big.text.includes('超出 1–4') && big.text.includes('只留前 24 个'),
    big.text.split('\n').filter((l) => l.includes('importance') || l.includes('keywords')).join(' / ').slice(0, 160))
  const low = await eng.call('memory_update', { id: bigId, importance: -5, keywords: many.slice(0, 26) }, exec)
  const after = ldb.findById(bigId)?.row
  const kws2 = String(after?.keywords ?? '').split(',').filter(Boolean)
  check('C18 update 也夹：-5 落库 1、26 个关键词落库 24 个', after?.importance === 1 && kws2.length === 24,
    `importance=${after?.importance} kw=${kws2.length}`)
  check('C18b update 的夹法同样在回执里说清', low.text.includes('超出 1–4') && low.text.includes('只留前 24 个'), low.text.slice(0, 120))
  // 历史行 / 导入行可能带着越界值落库；打分侧必须兜住，否则一条 99 就能长期压住整个榜。
  ldb.db.prepare(`INSERT INTO fact (id, content, title, keywords, project, importance, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run('legacy99x', '探针：算分时夹住越界重要度，这条故意用 99 直接入表', '', '越界,算分', '探针', 99, 'active', Date.now(), Date.now())
  const scored = await eng.call('memory_search', { query: '越界重要度 算分', k: 3, explain: true, budget: 0, expand: false }, exec)
  check('C18c 历史越界值照样能被搜到（检索这条路不炸）', /legacy99x|越界重要度/.test(scored.text), scored.text.split('\n')[0].slice(0, 80))
  // 注入用的 keywordHitScore 直接拿 importance 算权重：旧的 1+(imp-1)*0.25 会让 99 变成 25.5。
  const Meow = await mod('vendor/meow-memory/lib/index.js')
  const khsDoc = (imp) => ({ id: `x${imp}`, level: 'fact', title: '', content: '部署 迁移 步骤', keywords: '部署,迁移', project: '探针', importance: imp, status: 'active', created_at: 1, updated_at: 1 })
  const hi = Meow.keywordHitScore('部署 迁移', [khsDoc(99)], { k: 1 })[0]?.score ?? NaN
  const lo = Meow.keywordHitScore('部署 迁移', [khsDoc(4)], { k: 1 })[0]?.score ?? NaN
  check('C18c2 打分侧把越界重要度夹到 4：99 与 4 的分数一模一样（旧口径相差约 14.6 倍）',
    Number.isFinite(hi) && Math.abs(hi - lo) < 1e-9,
    `99→${hi.toFixed(4)} / 4→${lo.toFixed(4)}`)
  const p28Src = readFileSync(join(root, 'vendor', 'meow-memory', 'lib', 'index.js'), 'utf8')
  check('C18d 写入与打分两处都夹 1–4（源码形状）',
    p28Src.includes('var IMPORTANCE_MIN = 1;')
    && (p28Src.match(/Math\.max\(IMPORTANCE_MIN, Math\.min\(IMPORTANCE_MAX/g) ?? []).length >= 3,
    '')
  ldb.close?.()
}

// ── C3 库位置：与 DSH 同位置，dataDir 只放派生物 ───────────────
const wsDb = join(wsA, '.dsh-meow', 'memory.db')
const inDataDir = readdirSync(dataDir).filter((f) => f.endsWith('.db') || f === 'db')
check('C3 workspace 库落在 <ws>/.dsh-meow/memory.db（与 DSH 同一文件）', existsSync(wsDb), wsDb)
check('C3 dataDir 里没有记忆库（只放配置/派生物）', inDataDir.length === 0, inDataDir.join(',') || '空')

// ── C4 信任门 ────────────────────────────────────────────────
// 造一个「看起来像从别处搬来的」库目录：里面有不是本插件产生的文件
mkdirSync(join(wsB, '.dsh-meow'), { recursive: true })
writeFileSync(join(wsB, '.dsh-meow', 'notes.txt'), 'not mine\n')
const guardB = eng.trustState(wsB)
const refused = await eng.call('memory_remember', {
  content: '探针：这条不该被写进陌生库',
  project: '探针',
  keywords: ['探针', '信任门'],
  importance: 1,
}, { cwd: wsB })
check('C4 陌生库 auto 策略拒绝写（refused，且不抛异常）', refused.refused === true && guardB.trusted === false, `${guardB.reason} / ${refused.refused}`)
check('C4 拒绝话术说清目录 + 给一条能粘的命令', refused.text.includes('trust') && refused.text.includes(wsB), refused.text.split('\n')[0])
const trustedB = eng.trust(wsB)
const wroteB = await eng.call('memory_remember', {
  content: '探针：信任之后这条能写进来',
  project: '探针',
  keywords: ['探针', '信任后'],
  importance: 1,
}, { cwd: wsB })
check('C4 trust 之后同一个库能写（不需要重启引擎）', trustedB.trusted === true && wroteB.refused !== true, String(wroteB.refused))

// ── C13 库版本门（P0-5 / U8）：库比适配层新就只读，不猜新字段 ────────
// 造一个「被更新版本写过」的库：user_version 抬到 99。meow 自己从不碰这个值
// （`grep user_version vendor/meow-memory/lib/index.js` 零命中），所以它是安全的记账位。
const MeowC = await mod('vendor/meow-memory/lib/index.js')
const wsC = join(tmp, 'ws-c')
mkdirSync(wsC, { recursive: true })
MeowC.getDb(wsC, '.dsh-meow').db.exec('PRAGMA user_version = 99')
const newerWrite = await eng.call('memory_remember', {
  content: '探针：这条不该被写进 v99 的库',
  project: '探针',
  keywords: ['探针', '版本门'],
  importance: 1,
}, { cwd: wsC })
check(
  'C13 库 schema 比适配层新时拒绝写（refused，不抛异常，不猜字段）',
  newerWrite.refused === true && /schema v99/.test(newerWrite.text) && newerWrite.schema?.readOnly === true,
  newerWrite.text.split('\n')[0],
)
const migNewer = eng.migrateSchema(wsC, { dryRun: true })
const v0State = eng.schemaState(wsA)
const migOld = eng.migrateSchema(wsA, {})
const v1State = eng.schemaState(wsA)
const wroteAfterMig = await eng.call('memory_remember', {
  content: '探针：迁移只动 user_version，写路径照旧',
  project: '探针',
  keywords: ['探针', '迁移后'],
  importance: 1,
}, { cwd: wsA })
check(
  'C13 拒绝话术给两条真出路、不降级；v0 老库 migrate 到 v1 后照旧写得进去',
  newerWrite.text.includes('npm i -g dsh-macro-memory@latest') &&
    newerWrite.text.includes('macro-memory migrate') &&
    migNewer.reason === 'db-newer' &&
    v0State.dbVersion === 0 &&
    migOld.reason === 'stamped' && migOld.to === 1 && Boolean(migOld.backup) &&
    v1State.dbVersion === 1 &&
    wroteAfterMig.refused !== true,
  `新版不降级=${migNewer.reason} / v0→v${migOld.to}（副本 ${migOld.backup ? '有' : '无'}）`,
)

// ── C5 注入 ─────────────────────────────────────────────────
const inj = eng.injection()
check('C5 L0 注入 ≤1,300 字符', inj.length <= 1300, `${inj.length} 字符`)
check('C5 L0 里点了 memory_remember 的名字（模型得知道有这工具）', inj.includes('memory_remember'), '')

// ── C7 CLI（独立进程，与引擎无关） ────────────────────────────
{
  let out = ''
  let code = 0
  try {
    out = execFileSync(process.execPath, [join(root, 'bin', 'macro-memory.mjs'), '--help'], {
      encoding: 'utf8',
      env: { ...process.env, MACRO_MEMORY_HOME: dataDir },
    })
  } catch (err) {
    code = err.status ?? 1
    out = String(err.stdout ?? '')
  }
  check('C7 CLI --help 退出 0 且列出 mcp 子命令', code === 0 && out.includes('mcp') && out.includes('所有 agent'), `exit=${code}`)
  check('C7 CLI --help 写明 project 的 * 是项目索引（0.49.2 能力不能在门面上缺席）', out.includes('project <项目名|*>'), 'project 行')
}

// ── C14 CLI search：参数要真的透传，过滤不能把别的项目带回来 ─────────
// [0.50.1] 这三条命令以前只能从工具面用：CLI 的 cmdSearch 只送 query/budget/k，
// `--project` 被丢了；补上之后又发现默认星图扩散会把别的项目混进来。这里把两条边界
// 一起钉住：参数要到得了引擎，带过滤时星图缺席也不能静默混入。
// [0.51.4] 过滤不再一刀切掉扩散：星图接上时先按本地行核对再融合（probe-graphfilter）；
// 星图缺席（--no-nebula）时仍只给本地结果，并明确说「过滤已在本地生效」。
{
  const runCli = (argv) => {
    let stdout = ''
    let status = 0
    try {
      stdout = execFileSync(process.execPath, [join(root, 'bin', 'macro-memory.mjs'), ...argv, '--home-dir', home], {
        encoding: 'utf8',
        cwd: wsA,
        // CLI 子进程必须用与引擎同一份全局目录：P25 起「库已存在但本机没信任过」不再自动信任，
        // 换一个 home 就等于换一份信任表（判据要测的是 --project/--mode 路由，不是信任门）。
        env: { ...process.env, MACRO_MEMORY_HOME: home },
      })
    } catch (err) {
      status = err.status ?? 1
      stdout = String(err.stdout ?? '')
    }
    return { status, stdout }
  }
  // 第一条 C2 已经写在「探针」项目里；这里只补一条别的项目，CLI 只跑两次搜索，
  // 避免为了造数据多起两个子进程（每起一次都要重新装引擎）。
  const other = await eng.call('memory_remember', {
    content: '另一个项目的预发库说明（CLI 过滤回归）',
    project: '别的',
    keywords: ['预发', '只读'],
    importance: 2,
    level: 'fact',
  }, exec)
  const filtered = runCli(['search', '预发库 只读', '--cwd', wsA, '--project', '探针', '--json', '--k', '5', '--no-nebula'])
  let filteredText = ''
  try { filteredText = String(JSON.parse(filtered.stdout).text ?? '') } catch { /* 非 JSON 时用原文兜底 */ }
  if (filteredText === '') filteredText = filtered.stdout
  check(
    'C14 CLI search 把 --project 送到引擎；星图缺席时过滤只在本地生效，不混入别的项目',
    other.refused !== true && filtered.status === 0 &&
      id.length > 0 &&
      filteredText.includes('预发库只读') &&
      !filteredText.includes('另一个项目的预发库说明') &&
      filteredText.includes('已在本地结果上生效'),
    `status=${filtered.status} / 另一项目=${filteredText.includes('另一个项目的预发库说明')}`,
  )

  const similar = runCli(['search', '预发库 只读', '--cwd', wsA, '--mode', 'similar', '--id', id, '--json', '--k', '5', '--no-nebula'])
  let similarText = ''
  try { similarText = String(JSON.parse(similar.stdout).text ?? '') } catch { /* 同上 */ }
  if (similarText === '') similarText = similar.stdout
  check(
    'C14 CLI search 把 --mode similar 与 --id 送到引擎',
    similar.status === 0 && similarText.includes('相似'),
    `status=${similar.status} / ${similarText.slice(0, 60)}`,
  )
}

/**
 * C12 npx 口径——两次教训的两面，所以判据不能盯着字面。
 *
 * 0.8.0 那刀：npm 包叫 `dsh-macro-memory`、bin 叫 `macro-memory`。`npx -y macro-memory …`
 * 被 npx 当成「去找一个叫 macro-memory 的包」，npm 上没有 → `is not recognized`。
 * 0.9.0 那刀（P2-2 双包）：`macro-memory` **真的成为包名**之后，同一句话又变成正确写法。
 *
 * 所以这里不认字面，认实体：命令里 npx 要装的那个包名，必须 ∈ 本仓真的会发布的名字
 * （根 `package.json` 的 name + 双包模板的 name）；写了 `-p <包> <命令>` 时，
 * `<命令>` 还必须落在那两个包的 `bin` 里——否则 npx 装得到包、却找不到命令。
 */
{
  const docs = ['README.md', 'docs/CHANGELOG.md', 'bin/macro-memory.mjs', 'lib/core/engine.js']
  // md 只扫代码块里的行：正文里写出来的命令例子是叙述，不是「照抄就翻车」的安装指引。
  const commandLines = (f, text) => {
    const lines = text.split('\n')
    if (!f.endsWith('.md')) return lines.map((l, i) => [i + 1, l])
    const out = []
    let fence = false
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*```/.test(lines[i])) { fence = !fence; continue }
      if (fence) out.push([i + 1, lines[i]])
    }
    return out
  }

  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const dualPkg = JSON.parse(readFileSync(join(root, 'packages/macro-memory/package.json'), 'utf8'))
  const published = new Set([rootPkg.name, dualPkg.name].filter(Boolean))
  const knownBins = new Set([...Object.keys(rootPkg.bin ?? {}), ...Object.keys(dualPkg.bin ?? {})])

  const bad = []
  let seen = 0
  for (const f of docs) {
    const text = readFileSync(join(root, f), 'utf8')
    for (const [no, line] of commandLines(f, text)) {
      const m = line.match(/npx\s+(?:-y|--yes)\s+(?:-p\s+(\S+)\s+)?([^\s`]+)/)
      if (!m) continue
      seen += 1
      const [, pinned, first] = m
      const target = pinned ?? first
      const where = `${f}:${no}: ${line.trim().slice(0, 80)}`
      if (!published.has(target)) {
        bad.push(`${where} —— npx 要找的包「${target}」不在会发布的名单里（${[...published].join(' / ')}）`)
        continue
      }
      // `-p <包> <命令>`：命令名必须真在那个包的 bin 里，否则装到了也起不来
      if (pinned && !knownBins.has(first.replace(/@.*$/, ''))) {
        bad.push(`${where} —— -p ${pinned} 后面的「${first}」不在 bin 里（${[...knownBins].join(' / ')}）`)
      }
    }
  }
  check(
    'C12 npx 要装的包名真的是会发布的那个（-p <包> <命令> 的命令也必须落在 bin 里）',
    bad.length === 0,
    bad[0] ?? `${seen} 处命令，包名集合 ${[...published].join(' / ')}`,
  )

  const bins = Object.keys(rootPkg.bin ?? {})
  check('C12 package.json 的 bin 里带包名本身（npx -y <包名> 才找得到命令）', bins.includes(rootPkg.name), bins.join(', '))
}

/**
 * C11 裸包（0.8.1）：包的运行面里不能出现「装 DSH 才有」的裸依赖。
 * 0.8.0 的 meow 顶部 `import '@deepseek-ai/dsh-llm'`，干净机器上直接 ERR_MODULE_NOT_FOUND——
 * 这条把运行面复制到没有 node_modules 的目录里跑一遍 doctor，把这个洞焊死。
 */
{
  const bare = join(tmp, 'bare')
  // 把全局库与指针都圈进临时目录：否则 meow 的 autoMigrate 会把宿主真实的
  // `~/.dsh-meow` 复制进来（只是多读一次 + 一条 warn，但探针不该有这种噪音）。
  const dshHome = join(tmp, 'dsh-home-bare')
  const bareHome = join(dshHome, 'storages', 'meow-memory')
  mkdirSync(bareHome, { recursive: true })
  // [0.28.1] 走统一护栏：dshHome 必须是临时目录，写生产指针会被当场拒绝。
  writeHomePointer(bareHome, { dshHome })
  for (const d of ['bin', 'lib', 'vendor']) {
    cpSync(join(root, d), join(bare, d), {
      recursive: true,
      filter: (src) => !src.split(/[\\/]/).includes('node_modules'),
    })
  }
  cpSync(join(root, 'package.json'), join(bare, 'package.json'))
  let out = ''
  let code = 0
  try {
    out = execFileSync(process.execPath, [join(bare, 'bin', 'macro-memory.mjs'), 'doctor', '--no-nebula'], {
      encoding: 'utf8',
      cwd: bare,
      env: {
        ...process.env,
        DSH_HOME: dshHome,
        MACRO_MEMORY_HOME: join(tmp, 'bare-home'),
        MACRO_MEMORY_WORKSPACE: join(tmp, 'bare-ws'),
      },
    })
  } catch (err) {
    code = err.status ?? 1
    out = String(err.stdout ?? '')
  }
  const engineLine = out.split('\n').find((l) => l.includes('引擎')) || ''
  check(
    'C11 裸包（没有 node_modules）仍能装配：引擎就绪 + 8 工具 + L0 注入',
    !existsSync(join(bare, 'node_modules')) && out.includes('meow=就绪') && out.includes('memory_remember'),
    `exit=${code} ${engineLine.trim()}`,
  )
  check(
    'C11 宿主包不再靠天吃饭：vendor 自带 schemastery/cosmokit + compat 层替 dsh-llm',
    existsSync(join(bare, 'vendor', 'schemastery', 'lib', 'index.mjs')) &&
      existsSync(join(bare, 'vendor', 'cosmokit', 'lib', 'index.js')) &&
      existsSync(join(bare, 'lib', 'core', 'compat', 'dsh-llm.js')),
    '',
  )
}

// ── C6 MCP（最后跑：serveStdio 结束会关引擎） ──────────────────
{
  const { serveStdio } = await mod('lib/mcp/server.js')
  const input = new PassThrough()
  const output = new PassThrough()
  let buf = ''
  output.on('data', (d) => {
    buf += d.toString('utf8')
  })
  const done = serveStdio({ engine: eng, version: 'probe', name: 'macro-memory', input, output, log: () => {} })
  const send = (obj) => input.write(`${JSON.stringify(obj)}\n`)
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '0' } } })
  send({ jsonrpc: '2.0', method: 'notifications/initialized' })
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  send({ jsonrpc: '2.0', id: 3, method: 'nope' })
  input.write('{ 这不是 JSON\n')
  await new Promise((r) => setTimeout(r, 600))
  input.end()
  await done
  const lines = buf.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const byId = new Map(lines.map((m) => [m.id, m]))
  const init = byId.get(1)
  const list = byId.get(2)
  const tools = list?.result?.tools ?? []
  check('C6 initialize 回协议版本与 serverInfo', init?.result?.protocolVersion === '2025-06-18' && init?.result?.serverInfo?.name === 'macro-memory', init?.result?.protocolVersion)
  check('C6 tools/list 列出 10 个工具且每个都有 inputSchema', tools.length === 10 && tools.every((t) => t.inputSchema && t.inputSchema.type === 'object'), String(tools.length))
  check('C6 未知方法回 -32601', byId.get(3)?.error?.code === -32601, String(byId.get(3)?.error?.code))
  check('C6 坏 JSON 回 -32700（连接不断）', lines.some((m) => m.error?.code === -32700), '')
}

// ── C9 关闭 ─────────────────────────────────────────────────
// 判据不是「必须抛异常」：关掉之后工具可能抛、也可能回一句「尚未就绪」，
// 两者都算健康——真正要防的是**静默成功**（关了还在读写，说明有句柄没释放）。
let closed = false
let afterText = ''
try {
  const r = await eng.call('memory_search', { query: '关闭后', budget: 100 }, exec)
  afterText = r?.text ?? ''
} catch (err) {
  closed = true
  afterText = String(err?.message ?? err)
}
const healthy = closed || /尚未就绪|已关闭|已停|不可用/.test(afterText)
check('C9 close 之后不再静默成功（抛错或明说不可用）', healthy, closed ? '抛错' : afterText.slice(0, 60))

// ── C14 配置文件：BOM 可读、并发写不共踩同一个 tmp ─────────────────────────────
{
  const cfg = await mod('lib/core/config.js')
  const cdir = join(tmp, 'c14')
  mkdirSync(cdir, { recursive: true })
  const cfile = join(cdir, 'config.json')
  // 记事本 / PowerShell 5 写出来的 UTF-8 带 BOM；JSON.parse 见到 EF BB BF 直接抛，init 会永久失败。
  writeFileSync(cfile, `\uFEFF${JSON.stringify({ bandExpose: false })}\n`, 'utf8')
  const bomRead = cfg.loadConfig({ dir: cdir })
  check('C14a 带 BOM 的 config.json 能读（与 agents-file 的 readTarget 同口径）', bomRead.config.bandExpose === false, JSON.stringify(bomRead.config))

  const written = cfg.saveConfig({ dir: cdir }, { homeDir: 'D:/x' })
  const readBack = cfg.loadConfig({ dir: cdir })
  check('C14b saveConfig 合并后读得回新值，且没有 .tmp 残留', readBack.config.homeDir === 'D:/x'
    && !readdirSync(cdir).some((n) => n.endsWith('.tmp')), readdirSync(cdir).join(','))
  const src = readFileSync(join(root, 'lib', 'core', 'config.js'), 'utf8')
  check('C14c 临时文件名带 pid + 随机后缀（两个写者不共踩一个 .tmp）', /\.\$\{process\.pid\}\.\$\{Date\.now\(\)\.toString\(36\)\}/.test(src), written)
  check('C14d saveConfig 在读到写之间文件被改过时报错而不是静默覆盖', /mtimeMs !== after\.mtimeMs/.test(src), '')

  // [2026-12-13 P37] 配置里的类型错误要在配置文件这一层说清，而不是炸到 Meow 的 path.join
  const badDir = join(tmp, 'c14bad')
  mkdirSync(badDir, { recursive: true })
  const badFile = join(badDir, 'config.json')
  writeFileSync(badFile, JSON.stringify({ projectDir: 123 }), 'utf8')
  let badErr = null
  try {
    cfg.loadConfig({ dir: badDir })
  } catch (err) {
    badErr = err
  }
  check(
    'C14e projectDir 不是字符串时 loadConfig 明说是哪个文件哪个键',
    badErr !== null && /projectDir 必须是字符串/.test(String(badErr.message)) && String(badErr.message).includes(badFile),
    badErr ? String(badErr.message).slice(0, 70) : '没有报错',
  )
  const absDir = join(tmp, 'c14abs')
  mkdirSync(absDir, { recursive: true })
  let absErr = null
  try {
    cfg.writeConfigFile({ dir: absDir }, { projectDir: join(tmp, 'c14abs-target') })
  } catch (err) {
    absErr = err
  }
  check(
    'C14f 绝对路径的 projectDir 写不进去（库目录只能是工作区内的相对路径）',
    absErr !== null && /相对路径/.test(String(absErr.message)) && !existsSync(join(absDir, 'config.json')),
    absErr ? String(absErr.message).slice(0, 60) : '居然写了',
  )

  // [2026-12-17 P495] 读→合并→写必须整段互斥；只比一次 mtime/size 挡不住比对后才写进来的别人更新
  const raceDir = join(tmp, 'c14race')
  mkdirSync(raceDir, { recursive: true })
  cfg.writeConfigFile({ dir: raceDir }, { projectDir: '.dsh-meow', macro: { base: 1 } })
  const raceFile = join(raceDir, 'config.json')
  const sig = join(raceDir, 'a.sig')
  const ack = join(raceDir, 'a.ack')
  const bStart = join(raceDir, 'b.start')
  const bDone = join(raceDir, 'b.done')
  const childFile = join(raceDir, 'race.mjs')
  writeFileSync(childFile, String.raw`
import fs from 'node:fs'
import { join } from 'node:path'
import { syncBuiltinESMExports } from 'node:module'
const [mode, dir, sig, ack, bStart, bDone, url] = process.argv.slice(2)
if (mode === 'a') {
  const orig = fs.renameSync
  fs.renameSync = function(from, to) {
    if (String(to) === join(dir, 'config.json') && String(from).endsWith('.tmp')) {
      fs.writeFileSync(sig, 'here')
      const sab = new Int32Array(new SharedArrayBuffer(4))
      const t0 = Date.now()
      while (!fs.existsSync(ack) && Date.now() - t0 < 10000) Atomics.wait(sab, 0, 0, 25)
    }
    return orig.apply(this, arguments)
  }
  syncBuiltinESMExports()
}
const { saveConfig } = await import(url)
if (mode === 'b') fs.writeFileSync(bStart, 'start')
saveConfig({ dir }, { macro: mode === 'a' ? { fromA: 1 } : { fromB: 2 } })
fs.writeFileSync(mode === 'a' ? join(dir, 'a.done') : bDone, 'done')
`, 'utf8')
  const cfgUrl = pathToFileURL(join(root, 'lib', 'core', 'config.js')).href
  const runRaceChild = (mode) => new Promise((resolve) => {
    const cp = spawn(process.execPath, [childFile, mode, raceDir, sig, ack, bStart, bDone, cfgUrl], {
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    cp.stdout.on('data', (d) => { out += d })
    cp.stderr.on('data', (d) => { err += d })
    cp.on('close', (code) => resolve({ code, out, err }))
  })
  const waitFile = async (p, ms) => {
    const t = Date.now()
    while (Date.now() - t < ms) {
      if (existsSync(p)) return true
      await new Promise((r) => setTimeout(r, 20))
    }
    return false
  }
  const aPromise = runRaceChild('a')
  const sigOk = await waitFile(sig, 10000)
  const bPromise = sigOk ? runRaceChild('b') : null
  const startOk = bPromise ? await waitFile(bStart, 5000) : false
  if (startOk) await waitFile(bDone, 300)
  writeFileSync(ack, 'go')
  const aRes = await aPromise
  const bRes = bPromise ? await bPromise : { code: -1, out: '', err: 'no-signal' }
  let finalCfg = null
  try {
    finalCfg = JSON.parse(readFileSync(raceFile, 'utf8'))
  } catch {}
  check(
    'P495 saveConfig 并发写不丢更新（锁覆盖读改写全程）',
    sigOk && startOk && aRes.code === 0 && bRes.code === 0
      && finalCfg?.macro?.fromA === 1 && finalCfg?.macro?.fromB === 2,
    JSON.stringify({ sigOk, startOk, aCode: aRes.code, bCode: bRes.code, macro: finalCfg?.macro, aErr: aRes.err.slice(-120), bErr: bRes.err.slice(-120) }),
  )

  // [2026-12-17 P509] 配置锁建锁后写持有者 token 失败，必须删掉刚建的空锁；否则下一次保存会白等 5 秒被空锁堵住
  const lockDir = join(tmp, 'c14lock')
  mkdirSync(lockDir, { recursive: true })
  cfg.writeConfigFile({ dir: lockDir }, { projectDir: '.dsh-meow', macro: { before: 1 } })
  const origWriteFile509 = fs.writeFileSync
  let injected509 = 0
  fs.writeFileSync = function (target, ...rest) {
    if (typeof target === 'number' && injected509 === 0) {
      injected509 += 1
      const err = new Error('simulated ENOSPC writing config lock token')
      err.code = 'ENOSPC'
      throw err
    }
    return origWriteFile509.call(this, target, ...rest)
  }
  syncBuiltinESMExports()
  let err509 = ''
  let ok509 = false
  try {
    cfg.saveConfig({ dir: lockDir }, { macro: { after: 2 } })
    ok509 = true
  } catch (e) {
    err509 = String(e?.message ?? e)
  } finally {
    fs.writeFileSync = origWriteFile509
    syncBuiltinESMExports()
  }
  let cfg509 = null
  try { cfg509 = JSON.parse(readFileSync(join(lockDir, 'config.json'), 'utf8')) } catch {}
  const lockLeft509 = existsSync(join(lockDir, 'config.json.lock'))
  check(
    'P509 配置锁写 token 失败要清掉空锁，下一次保存不被堵 5 秒',
    injected509 === 1 && ok509 && cfg509?.macro?.after === 2 && !lockLeft509,
    JSON.stringify({ injected509, ok509, err509: err509.slice(0, 120), macro: cfg509?.macro, lockLeft509 }),
  )
}

// ── C15 401：发现文件与在跑的服务令牌对不上时，不许自己开库 ───────────────────
{
  const { createServer } = await import('node:http')
  const cdir = join(tmp, 'c15')
  mkdirSync(cdir, { recursive: true })
  const srv = createServer((req, res) => {
    res.statusCode = 401
    res.end('unauthorized')
  })
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
  const port = srv.address().port
  const cl = await mod('lib/core/client.js')
  cl.writeServeInfo(cdir, { url: `http://127.0.0.1:${port}`, token: 'wrong-token', pid: process.pid, version: '8.8.8' })
  const disc = await cl.discover(cdir)
  check('C15 401 不当 standalone（只读收场，绝不自己开库）', disc.mode !== 'standalone' && disc.reason === 'unauthorized', `${disc.mode}/${disc.reason}`)
  const call = await cl.sharedCall({ dataDir: cdir, tool: 'memory_read', args: { id: 'x' } })
  check('C15b sharedCall 回 readonly，并说清是令牌对不上', call.mode === 'readonly' && call.reason === 'unauthorized' && /令牌/.test(String(call.text)), `${call.mode}/${call.reason}`)
  await new Promise((resolve) => srv.close(resolve))
}

// ── P517：探活成功后发现令牌在请求途中失效（POST /call 回 401）也不许退回直连写库 ──
{
  const { createServer } = await import('node:http')
  const pdir = join(tmp, 'p517post401')
  mkdirSync(pdir, { recursive: true })
  let postHit = 0
  const srv = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/stats') {
      res.statusCode = 200
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ ok: true }))
      return
    }
    if (req.method === 'POST' && req.url === '/call') {
      postHit += 1
      res.statusCode = 401
      res.end('unauthorized')
      return
    }
    res.statusCode = 404
    res.end('no')
  })
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
  const port = srv.address().port
  const cl = await mod('lib/core/client.js')
  cl.writeServeInfo(pdir, { url: `http://127.0.0.1:${port}`, token: 'valid-token-517', pid: process.pid, version: '8.8.8' })
  const disc = await cl.discover(pdir)
  const call = await cl.sharedCall({
    dataDir: pdir,
    tool: 'memory_remember',
    args: { content: 'P517 不应落盘', project: 'p517', keywords: ['p517'], importance: 1 },
    cwd: pdir,
    agentId: 'a517',
    sessionId: 's517',
  })
  check(
    'P517 探活 200 后 /call 回 401：sharedCall 必须 readonly/refused，不许 standalone 直连写库',
    disc.mode === 'shared' &&
      postHit === 1 &&
      call.mode === 'readonly' &&
      call.refused === true &&
      call.queued === false &&
      call.reason === 'unauthorized' &&
      /令牌/.test(String(call.text)) &&
      cl.pendingCount(pdir) === 0,
    JSON.stringify({ disc: disc.mode, postHit, mode: call.mode, refused: call.refused, queued: call.queued, reason: call.reason, pending: cl.pendingCount(pdir) }),
  )
  await new Promise((resolve) => srv.close(resolve))
}

// ── C16 老 id 迁移：引用表一起搬，且不再按条数逐行查 ──────────
{
  const { MemoryDb } = await mod('vendor/meow-memory/lib/index.js')
  const ldir = join(tmp, 'legacy')
  mkdirSync(ldir, { recursive: true })
  const db = new MemoryDb(join(ldir, 'memory.db'))
  const N = 60
  db.insertMany(Array.from({ length: N }, (_, i) => ({
    level: 'fact',
    content: `老 id 迁移探针 ${i}`,
    keywords: ['迁移'],
    importance: 2,
  })))
  db.db.exec("CREATE TABLE IF NOT EXISTS memory_expiry (memory_id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, hint TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'explicit', saved_at INTEGER NOT NULL)")
  db.db.exec("CREATE TABLE IF NOT EXISTS memory_slots (memory_id TEXT PRIMARY KEY, level TEXT, subject TEXT, event TEXT, time TEXT, conclusion TEXT, saved_at INTEGER NOT NULL)")
  const stamp = Date.now()
  for (let i = 0; i < N; i += 1) {
    const legacyId = `aaaaaaaa-bbbb-cccc-dddd-${String(i).padStart(12, '0')}`
    db.db.prepare('UPDATE fact SET id = ? WHERE content = ?').run(legacyId, `老 id 迁移探针 ${i}`)
    db.db.prepare('INSERT INTO memory_expiry (memory_id, expires_at, saved_at) VALUES (?,?,?)').run(legacyId, stamp + 86400000, stamp)
    db.db.prepare('INSERT INTO memory_slots (memory_id, level, saved_at) VALUES (?,?,?)').run(legacyId, 'fact', stamp)
  }
  // 非 UUID 的短 id（导入/第三方 fixture）不在迁移范围：改它会和 nebula 的 links、导出的 id 脱钩。
  db.insert({ level: 'fact', id: 'dup0001abc', content: '导入短 id 不该被改名', keywords: ['迁移'], importance: 2 })
  // 记一次 upgrade() 里 SELECT 的条数：老实现是「整表取 id + 每行再查 created_at」，
  // 60 条要多付 60 次读；新实现固定成本（每层一条 + 一次引用表探查）。写语句本来就要逐行搬，不算。
  const origP = db.p.bind(db)
  let selCalls = 0
  db.p = (sql) => { if (/^\s*SELECT/i.test(String(sql))) selCalls += 1; return origP(sql) }
  db.upgrade()
  db.p = origP
  const ids = db.db.prepare('SELECT id FROM fact').all().map((r) => String(r.id))
  const renamedOk = ids.filter((id) => /^[0-9a-z]{9}-/.test(id)).length === N
  check('C16 老 UUID id 全部改写成时间前缀，导入的短 id 保持原样', renamedOk && ids.includes('dup0001abc'), `${renamedOk}/${ids.includes('dup0001abc')}`)
  const orphan = (table) => Number(db.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE memory_id NOT IN (SELECT id FROM fact)`).get().n)
  check('C16 到期提醒跟着 id 一起搬（不留孤儿行）', orphan('memory_expiry') === 0, `孤儿 ${orphan('memory_expiry')} 行`)
  check('C16 槽位跟着 id 一起搬（不留孤儿行）', orphan('memory_slots') === 0, `孤儿 ${orphan('memory_slots')} 行`)
  check('C16 upgrade 的读取次数不随条数增长（60 条 < 20 次 SELECT）', selCalls < 20, `${selCalls} 次`)
  db.close()
}

// ── C19 config.json 的 agent.id / projectDir 要真的生效（P38） ─────────
// 修前：config.json 只有 init 读，CLI 每次调用硬写 agentId:'cli'——配置里的 codex
// 从没生效过，owner 记成 cli，private 也归 cli。这里起真子进程，看库里的 owner 落谁。
{
  const writeCfg = (dir, body) => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'config.json'), `${JSON.stringify({ version: 1, homeDir: '', engines: { meow: {} }, macro: {}, ...body }, null, 2)}\n`, 'utf8')
  }
  const runCliCfg = (dataDirP, argv, cwd) => {
    let stdout = ''
    try {
      stdout = execFileSync(process.execPath, [join(root, 'bin', 'macro-memory.mjs'), ...argv, '--data-dir', dataDirP, '--home-dir', home, '--cwd', cwd, '--no-nebula'], {
        encoding: 'utf8',
        cwd,
        env: { ...process.env, MACRO_MEMORY_HOME: home },
      })
    } catch (err) {
      stdout = String(err.stdout ?? '')
    }
    return stdout
  }
  const ownerOf = (dbFile, needle) => {
    const db = new DatabaseSync(dbFile, { readOnly: true })
    try {
      const row = db.prepare('SELECT o.owner FROM mem_owner o JOIN fact f ON f.id = o.id WHERE f.content LIKE ? LIMIT 1').get(`${needle}%`)
      return row ? String(row.owner) : ''
    } finally {
      db.close()
    }
  }

  const cfgCodex = join(tmp, 'data-codex')
  const wsP = join(tmp, 'ws-p38')
  mkdirSync(wsP, { recursive: true })
  writeCfg(cfgCodex, { projectDir: 'mem-x', agent: { id: 'codex', label: 'Codex' } })
  runCliCfg(cfgCodex, ['remember', 'P38 归属探针：配置里的 agent.id 要写进 owner', '--project', '全局', '--keywords', '探针,归属'], wsP)
  const memX = join(wsP, 'mem-x', 'memory.db')
  const ownerCodex = existsSync(memX) ? ownerOf(memX, 'P38 归属探针') : ''
  check('C19a config.json 的 agent.id 生效：CLI 写库的 owner 是 codex', ownerCodex === 'codex', ownerCodex || '（库里没有这条）')
  check('C19b config.json 的 projectDir 生效：库落在 mem-x，工作区根上没有 .dsh-meow', existsSync(memX) && !existsSync(join(wsP, '.dsh-meow', 'memory.db')), memX)

  const cfgPlain = join(tmp, 'data-plain')
  const wsQ = join(tmp, 'ws-p38b')
  mkdirSync(wsQ, { recursive: true })
  writeCfg(cfgPlain, { projectDir: '.dsh-meow' })
  runCliCfg(cfgPlain, ['remember', 'P38 旧默认探针：没配置 agent.id 时仍归 cli', '--project', '全局', '--keywords', '探针,归属'], wsQ)
  const plainDb = join(wsQ, '.dsh-meow', 'memory.db')
  const ownerPlain = existsSync(plainDb) ? ownerOf(plainDb, 'P38 旧默认探针') : ''
  check('C19c 没配置 agent.id 时沿用旧默认 cli（老库归属不换人）', ownerPlain === 'cli', ownerPlain || '（库里没有这条）')

  // [P52] `--agent` 是所有子命令都收的旗标，以前只有 init / attach 真读它。
  runCliCfg(cfgCodex, ['remember', 'P52 旗标探针：显式 --agent 要盖过配置', '--project', '全局', '--keywords', '探针,归属', '--agent', 'reviewer'], wsP)
  const ownerFlag = existsSync(memX) ? ownerOf(memX, 'P52 旗标探针') : ''
  check('C19d 显式 --agent 盖过配置里的 agent.id（这次归属是 reviewer）', ownerFlag === 'reviewer', ownerFlag || '（库里没有这条）')
  runCliCfg(cfgPlain, ['remember', 'P52 旗标探针：没配置时显式 --agent 也生效', '--project', '全局', '--keywords', '探针,归属', '--agent', 'reviewer'], wsQ)
  const ownerFlagPlain = existsSync(plainDb) ? ownerOf(plainDb, 'P52 旗标探针') : ''
  check('C19e 没配置 agent.id 时，显式 --agent 也不许落回 cli', ownerFlagPlain === 'reviewer', ownerFlagPlain || '（库里没有这条）')
}

// ── C20 全局目录不接受「含糊的路径」：相对路径当场拒绝，被拒的绝对路径要报实况（P39） ──
{
  let thrown = ''
  try {
    const bad = await createMacroEngine({ dataDir: join(tmp, 'data-bad-home'), homeDir: 'relative-home', withNebula: false, meow: { autoMigrate: false } })
    await bad.close().catch(() => {})
  } catch (err) {
    thrown = String(err?.message ?? err)
  }
  check('C20a 相对路径的 homeDir 当场拒绝（不静默退回默认目录）', thrown.includes('绝对路径') && thrown.includes('relative-home'), thrown.slice(0, 90) || '（没抛）')

  const Meow = await mod('vendor/meow-memory/lib/index.js')
  const activeNow = String(Meow.activeHomeDir() ?? '')
  check('C20b 引擎报的 homeDir 是实际在用的那一个（不是请求值）', eng.homeDir === activeNow && activeNow !== '', `${eng.homeDir} / ${activeNow}`)

  if (process.platform === 'win32') {
    const blockedHome = process.env.SystemRoot ?? 'C:\\Windows'
    const g = await createMacroEngine({ dataDir: join(tmp, 'data-win-home'), homeDir: blockedHome, withNebula: false, meow: { autoMigrate: false } })
    check('C20c 系统目录被引擎拒绝时如实标记 homeDirIgnored，并给出实况目录', g.homeDirIgnored === true && g.homeDir !== blockedHome && g.homeDir === String(Meow.activeHomeDir() ?? ''), `${g.homeDirIgnored} / ${g.homeDir}`)
    await g.close().catch(() => {})
  } else {
    check('C20c 系统目录被引擎拒绝时如实标记 homeDirIgnored（非 Windows 跳过真实目录）', true, 'skip')
  }
}

// ── C21 条数/窗口/相关度给脏了：先说「不是数字」，不许说成「超出范围」（P53） ──
{
  // 单独装配：C11/C13/C20 换过全局目录，前面那个共享 eng 已经被收掉，不能复用。
  const wsC53 = join(tmp, 'ws-c53')
  mkdirSync(wsC53, { recursive: true })
  const g53 = await createMacroEngine({ dataDir: join(tmp, 'data-c53'), homeDir: join(tmp, 'home-c53'), projectDir: '.dsh-meow', withNebula: false, meow: { autoMigrate: false } })
  await g53.trust(wsC53)
  const e53 = { cwd: wsC53, agentId: 'probe53', sessionId: 'probe53-1' }
  const wrote = await g53.call('memory_remember', {
    content: 'P53 探针：k 与 content_max 给的不是数字时，回执要说不是数字',
    project: '全局',
    keywords: ['P53', '探针', '条数', '窗口', '相关度', '脏参数', '说明', '边界', '测试', '口径', '11', '12'],
    importance: 2,
  }, e53)
  check('C21a 夹具写入成功', wrote.refused !== true && String(wrote.text ?? '').includes('记忆已写入'), String(wrote.text ?? '').split('\n')[0].slice(0, 80))
  const kBad = await g53.call('memory_search', { query: 'P53 探针', k: 'abc' }, e53)
  const kText = String(kBad.text ?? '')
  check('C21b k 给的不是数字时说「不是数字」，不说「超出 1–50」', kText.includes('不是数字') && !kText.includes('超出 1–50'), kText.split('\n').filter((l) => l.includes('给的是')).join(' | ').slice(0, 120))
  const cmBad = await g53.call('memory_search', { query: 'P53 探针', content_max: 'abc' }, e53)
  const cmText = String(cmBad.text ?? '')
  check('C21c content_max 给的不是数字时说「不是数字」，不说「超出 0–5000」', cmText.includes('不是数字') && !cmText.includes('超出 0–5000'), cmText.split('\n').filter((l) => l.includes('给的是')).join(' | ').slice(0, 120))
  const relBad = await g53.call('memory_search', { query: 'P53 探针', min_rel: 'abc' }, e53)
  const relText = String(relBad.text ?? '')
  check('C21d min_rel 给的不是数字时说「不是数字」，不说「不在 0–1 里」', relText.includes('不是数字') && !relText.includes('不在 0–1 里'), relText.split('\n').filter((l) => l.includes('给的是')).join(' | ').slice(0, 120))
  const kRange = await g53.call('memory_search', { query: 'P53 探针', k: 999 }, e53)
  check('C21e 真超范围的 k 仍照旧说「超出 1–50」', String(kRange.text ?? '').includes('超出 1–50'), String(kRange.text ?? '').split('\n').filter((l) => l.includes('给的是')).join(' | ').slice(0, 120))
  await g53.close().catch(() => {})
}

// ── C22 只给 find、漏写 replace：不许当成「删掉这一段」还报「已更新」（P57） ──
{
  const wsC57 = join(tmp, 'ws-c57')
  mkdirSync(wsC57, { recursive: true })
  const g57 = await createMacroEngine({ dataDir: join(tmp, 'data-c57'), homeDir: join(tmp, 'home-c57'), projectDir: '.dsh-meow', withNebula: false, meow: { autoMigrate: false } })
  const e57 = { cwd: wsC57, agentId: 'probe57', sessionId: 'probe57-1' }
  const body57 = 'P57 探针：甲区的部署窗口在凌晨两点，回滚由我负责。'
  const w57 = await g57.call('memory_remember', {
    content: body57,
    project: '全局',
    keywords: ['P57', '探针', '补丁', 'replace', '删掉', '窗口', '回滚', '早餐', '面包', '牛奶', '口径', '13'],
    importance: 2,
  }, e57)
  const id57 = /id=([0-9a-z-]+)/i.exec(String(w57.text ?? ''))?.[1] ?? ''
  check('C22a 夹具写入成功', id57 !== '', String(w57.text ?? '').split('\n')[0].slice(0, 80))
  const bare = await g57.call('memory_update', { id: id57, patch: [{ find: '凌晨两点' }] }, e57)
  const bareText = String(bare.text ?? '')
  check(
    'C22b 漏写 replace 时说「这次没改」并点出 replace',
    bareText.includes('这次没改') && bareText.includes('replace'),
    bareText.split('\n')[0].slice(0, 120),
  )
  const after57 = await g57.call('memory_read', { id: id57, neighbors: 0 }, e57)
  check(
    'C22c 那一段原文还在（没有被静默删掉）',
    String(after57.text ?? '').includes('凌晨两点') && String(after57.text ?? '').includes('回滚由我负责'),
    String(after57.text ?? '').split('\n').slice(0, 2).join(' ').slice(0, 120),
  )
  const explicit = await g57.call('memory_update', { id: id57, patch: [{ find: '凌晨两点', replace: '' }] }, e57)
  const explicitText = String(explicit.text ?? '')
  const gone = await g57.call('memory_read', { id: id57, neighbors: 0 }, e57)
  check(
    'C22d 明写 replace: "" 仍照旧删掉那一段（合法路径没被堵）',
    explicitText.includes('已更新') && !String(gone.text ?? '').includes('凌晨两点'),
    explicitText.split('\n')[0].slice(0, 100),
  )
  await g57.close().catch(() => {})
}

// P89：context 超出 0–3 时 vendor 会静默夹值，回执必须自己说出来。
{
  const eng89 = await createMacroEngine({ dataDir: join(tmp, 'p89-data'), homeDir: home, projectDir: '.dsh-meow', withNebula: false })
  await eng89.trust(wsA)
  const e89 = { cwd: wsA, agentId: 'p89', sessionId: 'sess-p89-core' }
  for (let i = 0; i < 4; i++) {
    await eng89.call(
      'memory_remember',
      { content: `邻居边界夹具第${i}条：发布窗口定在凌晨两点，回滚由我负责`, project: 'p89', level: 'fact', importance: 2, keywords: ['发布窗口', '凌晨两点', '邻居', '上下文', '回滚', '排期'] },
      e89,
    )
  }
  const ctxOf = async (value) => String((await eng89.call('memory_search', { query: '发布窗口', context: value, k: 2 }, e89))?.text ?? '')
  const c89a = await ctxOf(5)
  check('C25a context 超过 3 时说「最多铺 3 条」', c89a.includes('最多铺 3 条') && c89a.includes('按 3 条算'), c89a.split('\n').slice(-1)[0].slice(0, 120))
  const c89b = await ctxOf(-2)
  check('C25b context 给负数时说清楚按 0 算、不铺开', c89b.includes('负数') && c89b.includes('按 0 算'), c89b.split('\n').slice(-1)[0].slice(0, 120))
  const c89c = await ctxOf(2.7)
  check('C25c context 带小数时说「只认整条数」并给出实际值', c89c.includes('整条数') && c89c.includes('按 2 条算'), c89c.split('\n').slice(-1)[0].slice(0, 120))
  const c89d = await ctxOf(2)
  check('C25d 合法的 context=2 不许多话', !c89d.includes('context 给的是'), c89d.split('\n').slice(-1)[0].slice(0, 120))
  // P90：带小数的 importance 会先四舍五入再夹——回执必须给出原值与实际写入值。
  const w90 = await eng89.call(
    'memory_remember',
    { content: '小数权重夹具：灰度发布的开关放在配置中心第三条', project: 'p90', level: 'fact', importance: 2.6, keywords: ['小数权重', '灰度发布', '开关', '配置中心', '夹具', '权重'] },
    e89,
  )
  const t90 = String(w90?.text ?? '')
  check('C26a remember 的 importance 带小数时给出原值（2.6），不是「number」', t90.includes('2.6 不是整数') && !t90.includes('number 不是整数'), t90.replace(/\n+/g, ' | ').slice(0, 140))
  const id90 = t90.match(/id=([0-9a-z-]+)/i)?.[1] ?? ''
  const u90 = await eng89.call('memory_update', { id: id90, importance: 2.4 }, e89)
  const tu90 = String(u90?.text ?? '')
  check('C26b update 的 importance 带小数时说「2.4 不是整数，按 2 写进去了」', tu90.includes('2.4 不是整数') && tu90.includes('按 2 写进去了'), tu90.replace(/\n+/g, ' | ').slice(0, 160))
  const u90b = await eng89.call('memory_update', { id: id90, importance: 3 }, e89)
  check('C26c 整数 importance 不许多话', !String(u90b?.text ?? '').includes('不是整数'), String(u90b?.text ?? '').replace(/\n+/g, ' | ').slice(0, 120))
  // P91：docId / docTitle 超 200 字会被切片，回执必须说原长度。
  const w91 = await eng89.call(
    'memory_remember',
    { content: '长文分组夹具：发布检查表放在共享盘的第三层目录', project: 'p91', level: 'fact', importance: 2, keywords: ['长文', '分组', '检查表', '共享盘', '夹具', '目录'], docId: 'D'.repeat(260), docTitle: '标题甲' },
    e89,
  )
  const t91 = String(w91?.text ?? '')
  check('C27a docId 超 200 字时说「给了 260 字，只留前 200 字」', t91.includes('docId（给了 260 字'), t91.replace(/\n+/g, ' | ').slice(0, 200))
  const w91b = await eng89.call(
    'memory_remember',
    { content: '长文标题夹具：灰度名单放在值班表第二页', project: 'p91', level: 'fact', importance: 2, keywords: ['长文', '标题', '灰度', '名单', '值班表', '夹具'], docId: 'doc91x', docTitle: 'T'.repeat(260) },
    e89,
  )
  const t91b = String(w91b?.text ?? '')
  check('C27b docTitle 超 200 字时说「给了 260 字，只留前 200 字」', t91b.includes('docTitle（给了 260 字'), t91b.replace(/\n+/g, ' | ').slice(0, 200))
  const w91c = await eng89.call(
    'memory_remember',
    { content: '短文档键夹具：回滚清单贴在发布页最下方', project: 'p91', level: 'fact', importance: 2, keywords: ['短文档', '分组键', '回滚', '清单', '发布页', '夹具'], docId: 'doc91y', docTitle: '短标题' },
    e89,
  )
  check('C27c 200 字以内的 docId/docTitle 不许多话', !String(w91c?.text ?? '').includes('只留前 200 字'), String(w91c?.text ?? '').replace(/\n+/g, ' | ').slice(0, 160))
  await eng89.close().catch(() => {})
}

// P64：as_of 的日期与检索参数写错时的口径——引擎不许把 2 月 30 号顺延成 3 月 2 号，
// CLI 不许把「这次一条都没查」退成 0。
{
  // 前面几段各自 close 过自己的引擎：meow 的库连接是共享的，这里必须新开一个再问。
  const eng64 = await createMacroEngine({ dataDir: join(tmp, 'p64-data'), homeDir: home, projectDir: '.dsh-meow', withNebula: false })
  await eng64.trust(wsA)
  const e64 = { cwd: wsA, agentId: 'p64', sessionId: 'sess-p64-core' }
  for (const raw of ['2026-02-30', '2026-13-01', '2026-04-31']) {
    let msg = ''
    try {
      await eng64.call('memory_search', { query: '预发库', as_of: raw }, e64)
    } catch (err) {
      msg = String(err?.message ?? '')
    }
    check(`C23 as_of=${raw} 不许被顺延到别的日子`, msg.includes('不存在') && msg.includes(raw), msg.slice(0, 140))
  }
  const good64 = await eng64.call('memory_search', { query: '预发库', as_of: '2026-12-13', k: 1 }, e64)
  const goodText64 = String(good64.text ?? '')
  check(
    'C23b 真实日期照旧能回溯（正常路径没被堵死）',
    goodText64.includes('as_of=2026-12-13'),
    goodText64.split('\n').filter((one) => one.includes('as_of='))[0]?.slice(0, 100) ?? goodText64.slice(0, 80),
  )
  const cli64 = (argv) => {
    try {
      execFileSync(process.execPath, [join(root, 'bin', 'macro-memory.mjs'), ...argv, '--home-dir', home, '--no-nebula'], {
        encoding: 'utf8',
        cwd: wsA,
        env: { ...process.env, MACRO_MEMORY_HOME: home },
      })
      return { status: 0 }
    } catch (err) {
      return { status: err.status ?? 1 }
    }
  }
  const badMode64 = cli64(['search', '预发库', '--cwd', wsA, '--mode', 'nope'])
  check('C23c CLI 模式名写错要退非 0（脚本不该把它当成空结果）', badMode64.status === 2, `status=${badMode64.status}`)
  const badLevel64 = cli64(['search', '预发库', '--cwd', wsA, '--level', 'nope'])
  check('C23d CLI 层名写错也退非 0', badLevel64.status === 2, `status=${badLevel64.status}`)
  const empty64 = cli64(['search', '这段词一条也匹配不上 xyzzy', '--cwd', wsA, '--k', '1'])
  check('C23e 真查了但没命中仍然是 0（不是把所有空结果都当错）', empty64.status === 0, `status=${empty64.status}`)
  // [local-patch 2026-12-13 P92] as_of 早于写入时间也是空手，但原因不是「过滤条件」。
const c92a = await eng64.call('memory_search', { query: '预发库', as_of: '2026-06-01', k: 3 }, e64)
const t92a = String(c92a?.text ?? '')
check('C28a as_of 早于创建时点明「as_of 太早」这条路', t92a.includes('按 as_of=2026-06-01 回溯') && t92a.includes('as_of 落在这些记忆写进去之前'), t92a.split('\n')[0].slice(0, 140))
const c92b = await eng64.call('memory_search', { query: '预发库', as_of: '2026-12-13', project: 'nope', k: 3 }, e64)
const t92b = String(c92b?.text ?? '')
check('C28b 同时给了过滤时要把过滤这条路也说上（正对照）', t92b.includes('project / status / days'), t92b.split('\n')[0].slice(0, 140))
// [local-patch 2026-12-14 P204] 原来写 2026-12-13（当天 00:00）：夹具是当天凌晨写的，
// as_of 一裁就真的一条不剩，回执说「那一刻没有可检索的记忆」是事实。要测的是「词没出现过」，
// 所以把 as_of 放到夹具之后（未来日期），让它只做回溯口径、不裁掉候选。
const c92c = await eng64.call('memory_search', { query: 'ZZQQXX', as_of: '2026-12-31', k: 3 }, e64)
const t92c = String(c92c?.text ?? '')
check('C28c as_of 之后的零命中照旧说「这个词没出现过」（别被新分支吞掉）', t92c.includes('这个词在库里一次都没出现过'), t92c.split('\n')[0].slice(0, 140))

// [local-patch 2026-12-13 P93] 同名文档跨多个 docId 时，抬头不能只报第一条的 id。
const kw93 = ['文档', '同名', '解析', '夹具', '甲', '乙']
await eng64.call('memory_remember', { content: '甲文档正文：发布窗口在周四', project: '全局', level: 'fact', importance: 2, keywords: kw93, docId: 'doc-alpha', docTitle: '同名文档' }, e64)
await eng64.call('memory_remember', { content: '乙文档正文：回滚窗口在周五', project: '全局', level: 'fact', importance: 2, keywords: kw93, docId: 'doc-beta', docTitle: '同名文档' }, e64)
const d93a = await eng64.call('memory_search', { query: '窗口', docScope: '同名文档' }, e64)
const t93a = String(d93a?.text ?? '')
check('C29a 同名跨两个 docId 时抬头把两个都列出来', t93a.includes('同名跨 2 个 docId') && t93a.includes('doc-alpha') && t93a.includes('doc-beta'), t93a.split('\n')[0].slice(0, 150))
check('C29b 确实按标题取到了两篇（不是只给一篇）', t93a.includes('甲文档正文') && t93a.includes('乙文档正文') && t93a.includes('共 2 条'), t93a.split('\n')[0].slice(0, 120))
const d93c = await eng64.call('memory_search', { query: '窗口', docScope: 'doc-beta' }, e64)
const t93c = String(d93c?.text ?? '')
check('C29c 用 docId 精确取一篇时不许多说「同名跨」', t93c.includes('（doc-beta）') && !t93c.includes('同名跨') && t93c.includes('共 1 条'), t93c.split('\n')[0].slice(0, 130))

// [local-patch 2026-12-13 P94] 文档视图里的短 id 必须能唯一定位。
const { uniquePrefixLen } = await import('../lib/macro/defs/project.js')
const dup30 = ['collide01-aaaa', 'collide01-bbbb']
check('C30a 同前缀的两条 id 要长到能分开', uniquePrefixLen(dup30[0], dup30) === 11 && uniquePrefixLen(dup30[1], dup30) === 11, String(uniquePrefixLen(dup30[0], dup30)))
check('C30b 没有同前缀时仍是 8 位', uniquePrefixLen('0mxlcyfr-abc', ['0mxlcyfr-abc', '0mxother-xyz']) === 8, String(uniquePrefixLen('0mxlcyfr-abc', ['0mxlcyfr-abc', '0mxother-xyz'])))
const pd30 = await eng64.call('memory_project', { project: '全局', group: 'docs' }, e64)
const tp30 = String(pd30?.text ?? '')
const shorts30 = [...tp30.matchAll(/· \[([^\]]+)\]/g)].map((m) => m[1])
check('C30c 文档列表里不会两行印出同一个短 id', shorts30.length >= 2 && new Set(shorts30).size === shorts30.length, JSON.stringify(shorts30))
check('C30d 每个短 id 都是真 id 的前缀且长度够', shorts30.every((x) => x.length >= 8) && new Set(shorts30).size === shorts30.length, JSON.stringify(shorts30))

await eng64.close().catch(() => {})
}

// ── C24 正文一字不差地「再更新一次」：不许假装改了，也不许把 updated_at 拨新（P79） ──
{
  const eng79 = await createMacroEngine({ dataDir: join(tmp, 'p79-data'), homeDir: home, projectDir: '.dsh-meow', withNebula: false })
  await eng79.trust(wsA)
  const e79 = { cwd: wsA, agentId: 'p79', sessionId: 'sess-p79-core' }
  const SAME = 'P79 观测：部署窗口定在周四上午十点'
  const w79 = await eng79.call('memory_remember', { content: SAME, level: 'fact', project: '全局', keywords: ['p79'], importance: 2 }, e79)
  const id79 = (String(w79.text ?? '').match(/id=([^\s）]+)/) || [])[1] ?? ''
  check('C24 夹具写入成功', id79 !== '', String(w79.text ?? '').slice(0, 80))
  const dbFile79 = join(wsA, '.dsh-meow', 'memory.db')
  const stampOf = () => {
    const db = new DatabaseSync(dbFile79, { readOnly: true })
    const row = db.prepare('SELECT updated_at AS u FROM fact WHERE id = ?').get(id79)
    db.close()
    return row ? Number(row.u) : 0
  }
  const stampBefore = stampOf()
  await new Promise((r) => setTimeout(r, 1200))
  const u79 = await eng79.call('memory_update', { id: id79, content: SAME }, e79)
  const uText79 = String(u79.text ?? '')
  check(
    'C24a 一字不差时说「这次没改」，不再报「已更新」',
    uText79.includes('一字不差') && !uText79.includes('✅ 已更新'),
    uText79.split('\n')[0].slice(0, 120),
  )
  const stampAfter = stampOf()
  check('C24b 没改动就不许把 updated_at 拨新', stampAfter === stampBefore, `${stampBefore} → ${stampAfter}`)
  const u79b = await eng79.call('memory_update', { id: id79, content: SAME + '，回滚由我负责' }, e79)
  check('C24c 真改了正文照旧报「已更新」（正常路径没被堵）', String(u79b.text ?? '').includes('已更新'), String(u79b.text ?? '').split('\n')[0].slice(0, 100))
  const stampMoved = stampOf()
  check('C24d 真改了才动 updated_at', stampMoved > stampBefore, `${stampBefore} → ${stampMoved}`)
  await eng79.close().catch(() => {})
}

// ── C31 零命中时只提真正给了的过滤条件（P118） ──
{
  const ws118 = mkdtempSync(join(tmp, 'p118-ws-'))
  const eng118 = await createMacroEngine({ dataDir: join(tmp, 'p118-data'), homeDir: home, projectDir: '.dsh-meow', withNebula: false })
  await eng118.trust(ws118)
  const e118 = { cwd: ws118, agentId: 'p118', sessionId: 'sess-p118-core' }
  const w118 = await eng118.call('memory_remember', { content: '青鸟独占词ZQ118：归档条目不该被当成不存在', level: 'fact', project: '归档项目', keywords: ['p118'], importance: 2 }, e118)
  const id118 = (String(w118.text ?? '').match(/id=([^\s）]+)/) || [])[1] ?? ''
  await eng118.call('memory_update', { id: id118, status: 'archived' }, e118)
  const arch118 = String((await eng118.call('memory_search', { query: '青鸟独占词ZQ118', expand: false }, e118)).text ?? '')
  check('C31a 词只在归档条目里时说清是 status 挡的', arch118.includes('status 默认只看 active'), arch118.split('\n')[0].slice(0, 120))
  check('C31b 没给 project 就不许先教人核对项目名', !arch118.includes('project='), arch118.split('\n')[0].slice(0, 160))
  check('C31c 并给出去掉 status 的具体写法', arch118.includes('status:"all"'), arch118.split('\n').slice(-2)[0]?.slice(0, 160))
  const proj118 = String((await eng118.call('memory_search', { query: '青鸟独占词ZQ118', status: 'all', project: '别的项目', expand: false }, e118)).text ?? '')
  check('C31d 真给了 project 就点名它', proj118.includes('project=别的项目'), proj118.split('\n')[0].slice(0, 120))
  const all118 = String((await eng118.call('memory_search', { query: '青鸟独占词ZQ118', status: 'all', expand: false }, e118)).text ?? '')
  check('C31e status:all 照旧能读到归档那条（正对照）', all118.includes('归档条目不该被当成不存在'), all118.split('\n')[0].slice(0, 120))
  await eng118.close().catch(() => {})
}

// ── C32 会话身份：makeExec 传进来的 sessionId 必须真的到达 vendor（P277） ──
{
  const ws277 = mkdtempSync(join(tmp, 'p277-ws-'))
  const eng277 = await createMacroEngine({ dataDir: join(tmp, 'p277-data'), homeDir: home, projectDir: '.dsh-meow', withNebula: false, meow: { autoMigrate: false } })
  await eng277.trust(ws277)
  const ea = { cwd: ws277, agentId: 'p277', sessionId: 'p277-sess-A' }
  const eb = { cwd: ws277, agentId: 'p277', sessionId: 'p277-sess-B' }
  const BASE = 'P277 深海里鲸歌回荡，尾鳍划开长长的水痕。'
  const w277 = await eng277.call('memory_remember', {
    content: BASE,
    level: 'fact',
    project: 'p277',
    keywords: ['p277鲸歌', '深海', '尾鳍', '水痕'],
    importance: 2,
  }, ea)
  const id277 = (String(w277.text ?? '').match(/id=([0-9a-z-]+)/) || [])[1] ?? ''
  check('C32a 夹具写入成功', id277 !== '', String(w277.text ?? '').slice(0, 80))
  const V277 = await mod('vendor/meow-memory/lib/index.js')
  const db277 = V277.getDb(ws277, '.dsh-meow')
  for (let i = 0; i < 4; i++) {
    db277.insert({
      level: 'fact',
      content: `P277 深海里鲸歌回荡，尾鳍划开水痕，样本 ${i}。`,
      keywords: ['p277鲸歌', '深海', '尾鳍', '水痕', `样本${i}`],
      importance: 2,
      project: 'p277',
    })
  }
  const row277 = db277.listSearchable('fact').find((r) => r.id === id277)
  check('C32b 引擎写入把 sessionId 记进 source_session', row277?.source_session === 'p277-sess-A', `source_session=${JSON.stringify(row277?.source_session)}`)
  const sa277 = String((await eng277.call('memory_search', { mode: 'similar', id: id277, k: 2, content_max: 40 }, ea)).text ?? '')
  const sb277 = String((await eng277.call('memory_search', { mode: 'similar', id: id277, k: 2, content_max: 40 }, eb)).text ?? '')
  check('C32c 换一个会话问相似检索，候选不被上一会话的 seen 吃掉', sb277 === sa277, `A=${sa277.split('\n')[0].slice(0, 60)} B=${sb277.split('\n')[0].slice(0, 60)}`)
  const sf277 = readdirSync(join(ws277, '.dsh-meow', 'sessions')).sort()
  check('C32d seen 账按传入的 sessionId 分开，不落进 unknown.json', sf277.includes('p277-sess-A.json') && sf277.includes('p277-sess-B.json') && !sf277.includes('unknown.json'), sf277.join(','))
  await eng277.close().catch(() => {})
}

await eng.close().catch(() => {})
try {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
} catch {
  /* Windows 上库句柄偶尔还没松手，临时目录留着不判红（系统 temp 会自己清） */
}

console.log('')
console.log(`${pass} PASS / ${fail} FAIL`)
if (fail > 0) process.exitCode = 1
