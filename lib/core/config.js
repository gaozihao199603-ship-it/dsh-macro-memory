/**
 * core/config —— 磁盘上的那一份 `config.json`。
 *
 * 为什么 core 需要自己的配置文件：DSH 侧的配置由 cordis schema 管（主人的 UI 里改），
 * 而「不装 DSH 的那一半」（MCP / CLI）没有 UI，只有一张纸。写在 `dataDir/config.json`，
 * 人可读、可 diff、可进 git，脚本也能直接改。
 *
 * 三条规矩：
 *  1. **读不懂就说不懂**：JSON 坏了就报错并把原文留在原地，绝不「悄悄用默认值覆盖」——
 *     那会把主人手写的配置吃掉，而且看不出来。
 *  2. **写要原子**：先写 `config.json.tmp` 再 rename。写到一半断电，旧文件还在。
 *  3. **不认识就留着**：本文件只认自己那几段，其余键原样保留（向前兼容：新版本写的
 *     字段被老版本读到，不该被删掉）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { CONFIG_FILE, resolveDataDir } from './paths.js'

/** 配置格式版本。改结构时 +1，并在这里写迁移。 */
export const CONFIG_VERSION = 1

/** 默认配置：正是 `macro-memory init` 写出来的样子。 */
export function defaultConfig(overrides = {}) {
  return {
    version: CONFIG_VERSION,
    /** workspace 内的库目录名（与 DSH 侧同名 = 同一份库）。 */
    projectDir: '.dsh-meow',
    /** 全局库目录，空串 = meow 默认（~/.dsh-meow）。 */
    homeDir: '',
    /** 这个 agent 是谁：写进 owner 与回执里的「（codex 记）」。 */
    agent: { id: '', label: '' },
    /**
     * 各引擎的覆盖配置，形状与 DSH 侧一致（meow 的键原样透传）。
     *
     * [macro-memory 0.17.0 · W3] 两个独立回滚面落在这里（见 docs/PLAN-COMMERCIAL.md §1.4）；
     * 默认值与 meow 的 `CONFIG_DEFAULTS` 必须一致，两处都改才算数：
     *  - `bandExpose: true`  档位露出（管「说不说」，不管「怎么排」）
     *  - `emptyGuard: false` 空手判定（默认关：行为改动，损失须先量化）
     */
    engines: {
      meow: { bandExpose: true, emptyGuard: false },
      nebula: {},
    },
    /** 融合层（注入字符数、回执语言等）。 */
    macro: {},
    /** CLI / MCP 侧的检索开关镜像（与 engines.meow 同值，便于只读工具直接读顶层）。 */
    bandExpose: true,
    emptyGuard: false,
    ...overrides,
  }
}

function configPathOf(opts) {
  const dataDir = resolveDataDir(typeof opts === 'string' ? { dir: opts } : opts ?? {})
  return { dataDir, file: path.join(dataDir, CONFIG_FILE) }
}

/**
 * [local-patch 2026-12-13 P37] config.json 是给人手改的，原来一个 projectDir: 123
 * 会一路活到 Meow 的 path.join，报 ERR_INVALID_ARG_TYPE 加一屏调用栈——看起来像插件坏了，
 * 其实只是配置文件写错类型。凡是会拼进路径/传给引擎的键，在这里就说清哪个文件、哪个键、
 * 现在是什么类型。空 projectDir 也拦：path.join(cwd, '') 会把库建在工作区根上。
 */
function checkConfigShape(config, file) {
  const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)
  const bad = (key, want, got) => {
    throw new Error(`${file} 的 ${key} 必须是${want}（现在是 ${got}）：这个值会直接拼进库路径或传给引擎，类型不对会在更远的地方炸，看不懂是谁的错。改好再跑。`)
  }
  const { projectDir, homeDir, agent, engines, macro } = config ?? {}
  if (typeof projectDir !== 'string') bad('projectDir', '字符串', typeOf(projectDir))
  if (projectDir.trim() === '') bad('projectDir', '非空字符串（例如 ".dsh-meow"）', '空串')
  if (path.isAbsolute(projectDir)) bad('projectDir', '相对路径（例如 ".dsh-meow"）', projectDir)
  if (projectDir.split(/[\\/]/).includes('..')) bad('projectDir', '不含 ".." 的相对路径', projectDir)
  if (typeof homeDir !== 'string') bad('homeDir', '字符串（空串表示用默认全局目录）', typeOf(homeDir))
  if (agent !== undefined && (agent === null || typeof agent !== 'object' || Array.isArray(agent))) {
    bad('agent', '对象（{"id":"…","label":"…"}）', typeOf(agent))
  }
  if (agent && agent.id !== undefined && typeof agent.id !== 'string') bad('agent.id', '字符串', typeOf(agent.id))
  if (agent && agent.label !== undefined && typeof agent.label !== 'string') bad('agent.label', '字符串', typeOf(agent.label))
  for (const key of ['engines', 'macro']) {
    const v = config?.[key]
    if (v !== undefined && (v === null || typeof v !== 'object' || Array.isArray(v))) bad(key, '对象', typeOf(v))
  }
}

/**
 * 读配置。
 * @returns {{file:string, dataDir:string, exists:boolean, config:object, raw:string|null}}
 * @throws 文件存在但不是合法 JSON 对象时抛错（调用方自己决定是提示还是退出）
 */
export function loadConfig(opts = {}) {
  const { dataDir, file } = configPathOf(opts)
  if (!fs.existsSync(file)) {
    return { file, dataDir, exists: false, config: defaultConfig(), raw: null }
  }
  // 记事本 / PowerShell 5 写出来的文件带 UTF-8 BOM，JSON.parse 会直接抛「Unexpected token」
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new Error(`${file} 不是合法 JSON：${err.message}（文件没动，改好再跑）`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${file} 顶层必须是对象，现在是 ${Array.isArray(parsed) ? '数组' : typeof parsed}`)
  }
  const merged = { ...defaultConfig(), ...parsed }
  checkConfigShape(merged, file)
  return { file, dataDir, exists: true, config: merged, raw }
}

/** 合并式改写：`patch` 只覆盖它提到的键，其余原样。 */
export function mergeConfig(current, patch) {
  const out = { ...current }
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (v === undefined) continue
    const cur = out[k]
    if (v !== null && typeof v === 'object' && !Array.isArray(v)
      && cur !== null && typeof cur === 'object' && !Array.isArray(cur)) {
      out[k] = mergeConfig(cur, v)
    } else {
      out[k] = v
    }
  }
  return out
}

const CONFIG_LOCK_WAIT_MS = 5000
const CONFIG_LOCK_STALE_MS = 10000
const lockSleep = new Int32Array(new SharedArrayBuffer(4))

function acquireConfigLock(file) {
  const lock = `${file}.lock`
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  const token = `${process.pid}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`
  const t0 = Date.now()
  while (true) {
    let fd
    try {
      fd = fs.openSync(lock, 'wx')
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err
      try {
        const st = fs.statSync(lock)
        if (Date.now() - st.mtimeMs > CONFIG_LOCK_STALE_MS) {
          fs.rmSync(lock, { force: true })
          continue
        }
      } catch { /* 锁刚被释放就继续抢 */ }
      if (Date.now() - t0 > CONFIG_LOCK_WAIT_MS) {
        throw new Error(`${file} 正被另一个进程改写（锁文件 ${lock} 等了 ${Math.round(CONFIG_LOCK_WAIT_MS / 1000)} 秒还没空），这一次没写；稍后重试。`)
      }
      Atomics.wait(lockSleep, 0, 0, 25)
      continue
    }
    try {
      fs.writeFileSync(fd, token, 'utf8')
    } catch (err) {
      try { fs.closeSync(fd) } catch {}
      try { fs.rmSync(lock, { force: true }) } catch {}
      if (Date.now() - t0 > CONFIG_LOCK_WAIT_MS) throw err
      Atomics.wait(lockSleep, 0, 0, 25)
      continue
    }
    try { fs.closeSync(fd) } catch {}
    return { lock, token }
  }
}

function releaseConfigLock({ lock, token }) {
  try {
    if (fs.readFileSync(lock, 'utf8') === token) fs.rmSync(lock, { force: true })
  } catch { /* 锁已不在或已换主人 */ }
}

function withConfigLock(file, fn) {
  const handle = acquireConfigLock(file)
  try {
    return fn()
  } finally {
    releaseConfigLock(handle)
  }
}

function writeConfigFileUnlocked(dataDir, file, body) {
  fs.mkdirSync(dataDir, { recursive: true })
  const next = { ...defaultConfig(), ...(body ?? {}), version: CONFIG_VERSION }
  checkConfigShape(next, file)
  // 键排序：stable stringify，主人 diff 时不会因为键序抖动看到假改动
  const text = `${JSON.stringify(sortKeys(next), null, 2)}\n`
  // 临时名带 pid + 随机后缀：两个写者不再共踩同一个 .tmp（原来是固定 `${file}.tmp`）
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`
  fs.writeFileSync(tmp, text, 'utf8')
  try {
    fs.renameSync(tmp, file)
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* 清不掉就留给人看 */ }
    throw err
  }
  return file
}

/**
 * 写配置（原子）。
 * @returns {string} 落盘路径
 */
export function writeConfigFile(opts, config) {
  // 两种调用姿势：writeConfigFile(config) / writeConfigFile(dataDirOrOpts, config)
  const isConfigOnly = config === undefined
  const target = isConfigOnly ? {} : opts
  const body = isConfigOnly ? opts : config
  const { dataDir, file } = configPathOf(target)
  return withConfigLock(file, () => writeConfigFileUnlocked(dataDir, file, body))
}

/** 存一下（读旧的、合新的、写回去）。 */
export function saveConfig(opts, patch) {
  const { dataDir, file } = configPathOf(opts)
  return withConfigLock(file, () => {
    const { config } = loadConfig(opts)
    const before = statOrNull(file)
    const merged = mergeConfig(config, patch)
    const after = statOrNull(file)
    // 读→合并→写不是原子的：中间有人改过就作废这一次，别用旧快照把别人的字段抹掉
    if (before && after && (before.mtimeMs !== after.mtimeMs || before.size !== after.size)) {
      throw new Error(`${file} 在读完之后被改过，这一次没写（重跑一次即可）`)
    }
    return writeConfigFileUnlocked(dataDir, file, merged)
  })
}

function statOrNull(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value === null || typeof value !== 'object') return value
  const out = {}
  for (const k of Object.keys(value).sort()) out[k] = sortKeys(value[k])
  return out
}
