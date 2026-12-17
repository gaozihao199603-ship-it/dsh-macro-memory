/**
 * 把 L0 写进宿主的「规矩文件」（AGENTS.md / CLAUDE.md / .cursor/rules/*）——
 * PLAN-UNIVERSAL §8.3 的文件围栏，唯一会碰用户文件的能力。
 *
 * 这一层只管读/写/删，语言与判断都留在 fence.js；CLI 只负责打印。三条不可越线：
 *  · 坏块（begin 在、end 不在）一律拒改，把决定权交回用户；
 *  · 写盘用 utf8 无 BOM，且保留文件原有的 BOM（如果本来有）；
 *  · 摘完只剩空白 → 删文件（留一个空 AGENTS.md 比不写更脏），并在回执里说清楚。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spliceBlock, stripBlock, locate, looksEmpty, detectEol } from './fence.js'
import { currentPlatform } from '../macro/platform.js'

/** 默认写 AGENTS.md：Codex、Cursor、Aider、大多数 MCP 宿主都认这个名字。 */
export const DEFAULT_TARGETS = ['AGENTS.md']

const WINDOWS_PROTECTED_ENV = ['SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData']
const WINDOWS_PROTECTED_FALLBACK = ['Windows', 'Program Files', 'Program Files (x86)', 'ProgramData']
const POSIX_PROTECTED_ROOTS = ['/etc', '/usr', '/bin', '/sbin', '/lib', '/lib64', '/boot', '/sys', '/proc', '/dev', '/System', '/Library', '/private/etc', '/private/var']
const MACOS_USER_TEMP_ROOTS = ['/private/var/folders/', '/private/tmp/']

/** 命中系统目录或盘符根时返回 true：--file 可以自定义，但不能把系统文件当规矩文件改。 */
export function isProtectedTarget(target, { platform = currentPlatform(), env = process.env } = {}) {
  if (typeof target !== 'string' || target.trim().length === 0) return false
  const P = platform === 'win32' ? path.win32 : path.posix
  const resolved = P.resolve(target.trim())
  const dir = P.dirname(resolved)
  if (dir === P.dirname(dir)) return true
  if (platform === 'win32') {
    const roots = []
    const add = (v) => {
      if (typeof v !== 'string' || v.trim().length === 0) return
      const r = P.resolve(v.trim()).replace(/[\\/]+$/, '').toLowerCase()
      if (r.length > 0 && !roots.includes(r)) roots.push(r)
    }
    for (const key of WINDOWS_PROTECTED_ENV) add(env?.[key])
    const drive = typeof env?.SystemDrive === 'string' && /^[A-Za-z]:$/.test(env.SystemDrive.trim()) ? env.SystemDrive.trim() : 'C:'
    for (const name of WINDOWS_PROTECTED_FALLBACK) add(P.join(`${drive}\\`, name))
    const low = resolved.toLowerCase()
    return roots.some((root) => low === root || low.startsWith(root + '\\'))
  }
  const low = resolved
  if (platform === 'darwin' && MACOS_USER_TEMP_ROOTS.some((root) => low.startsWith(root))) return false
  return POSIX_PROTECTED_ROOTS.some((root) => low === root || low.startsWith(root + '/'))
}

function blockedTarget(p) {
  const err = new Error(`目标路径不能位于系统目录或盘符根目录：${p}（--file 请指向项目内的工作文件）`)
  err.code = 'MACRO_TARGET_BLOCKED'
  return err
}

function assertTargetAllowed(p) {
  if (isProtectedTarget(p)) throw blockedTarget(p)
}

function linkedTarget(p) {
  const err = new Error(`目标路径经过符号链接或目录联接，已拒绝读写：${p}（请改指工作区内真实的普通文件）`)
  err.code = 'MACRO_TARGET_LINKED'
  return err
}

function assertNoLinks(from, parts, shown) {
  let cur = from
  for (const part of parts) {
    cur = path.join(cur, part)
    const st = fs.lstatSync(cur, { throwIfNoEntry: false })
    if (!st) break
    if (st.isSymbolicLink()) throw linkedTarget(shown)
  }
}

function throughExisting(abs, shown) {
  let cur = abs
  const tail = []
  while (true) {
    const st = fs.lstatSync(cur, { throwIfNoEntry: false })
    if (st) {
      if (st.isSymbolicLink()) throw linkedTarget(shown)
      break
    }
    const parent = path.dirname(cur)
    if (parent === cur) break
    tail.unshift(path.basename(cur))
    cur = parent
  }
  const real = fs.realpathSync.native(cur)
  return tail.length > 0 ? path.join(real, ...tail) : real
}

/** 检查并返回不含符号链接/目录联接的真实目标；root 是用户明确工作目录，允许它自身是别名。 */
function safeTargetPath(p, { root } = {}) {
  assertTargetAllowed(p)
  const abs = path.resolve(p)
  let candidate
  const rooted = typeof root === 'string' && root.trim().length > 0
  let inside = false
  let rootAbs = ''
  let rel = ''
  if (rooted) {
    rootAbs = path.resolve(root)
    rel = path.relative(rootAbs, abs)
    inside = rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
  }
  if (rooted && inside) {
    const rootReal = fs.realpathSync.native(rootAbs)
    if (rel === '') {
      candidate = rootReal
    } else {
      assertNoLinks(rootAbs, rel.split(path.sep), p)
      candidate = path.join(rootReal, rel)
    }
  } else if (rooted) {
    candidate = throughExisting(abs, p)
  } else {
    const fsRoot = path.parse(abs).root
    const parts = abs.slice(fsRoot.length).split(path.sep).filter(Boolean)
    let linkBase = fsRoot
    if (currentPlatform() === 'darwin' && ['var', 'tmp', 'etc'].includes(parts[0])) {
      const alias = path.join(fsRoot, parts[0])
      const aliasStat = fs.lstatSync(alias, { throwIfNoEntry: false })
      if (aliasStat?.isSymbolicLink()) {
        linkBase = fs.realpathSync.native(alias)
        parts.shift()
      }
    }
    assertNoLinks(linkBase, parts, p)
    candidate = throughExisting(abs, p)
  }
  assertTargetAllowed(candidate)
  const st = fs.lstatSync(candidate, { throwIfNoEntry: false })
  if (st?.isSymbolicLink()) throw linkedTarget(p)
  if (st && !st.isFile()) {
    const err = new Error(`目标路径不是普通文件，已拒绝读写：${p}`)
    err.code = 'MACRO_TARGET_NOT_FILE'
    throw err
  }
  return candidate
}

/** `--file a,b --file c` → ['AGENTS.md'…] 覆盖：rel 路径按工作区解析。 */
export function resolveTargets(cwd, { files } = {}) {
  const list = []
  const push = (v) => {
    if (typeof v !== 'string') return
    for (const piece of v.split(',')) {
      const s = piece.trim()
      if (s.length > 0) list.push(path.resolve(cwd, s))
    }
  }
  if (Array.isArray(files)) files.forEach(push)
  else push(files)
  if (list.length === 0) for (const t of DEFAULT_TARGETS) list.push(path.resolve(cwd, t))
  const out = [...new Set(list)]
  for (const p of out) safeTargetPath(p, { root: cwd })
  return out
}

function readTarget(p) {
  try {
    const raw = fs.readFileSync(p, 'utf8')
    // [local-patch 2026-12-11] BOM 必须剥掉再交给 fence：否则 spliceBlock 把它当正文的第一个字符，
    // 写回时 writeTarget 又加一个 BOM —— 带 BOM 的文件每注入一次就多一个 \uFEFF。
    const bom = raw.startsWith('\uFEFF')
    return { exists: true, text: bom ? raw.slice(1) : raw, bom }
  } catch (err) {
    if (err.code === 'ENOENT') return { exists: false, text: '', bom: false }
    throw err
  }
}

// [local-patch 2026-12-11] 原实现直接 writeFileSync 到用户文件：进程在写入中途被杀、或磁盘满，
// 用户的 AGENTS.md 会被截断——这是本插件唯一会碰的用户文件，代价最重。改成同目录 .tmp + rename：
// 要么用户看到旧的完整文件，要么看到新的完整文件。rename 失败（目标被编辑器占用等）才退回直接写。
function writeTarget(p, text, bom) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const body = (bom ? '\uFEFF' : '') + text
  const tmp = `${p}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`
  let mode = 0o666
  try {
    mode = fs.statSync(p).mode & 0o777 // 保留原文件权限；新文件用默认
  } catch {
    /* 新文件：走默认 mode */
  }
  try {
    fs.writeFileSync(tmp, body, { encoding: 'utf8', mode })
    fs.renameSync(tmp, p)
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    } catch {
      /* 清理失败不改变原错误 */
    }
    throw err
  }
}

/**
 * 写入或刷新块。返回 `{ path, action, chars, bytes, eol }`；
 * action ∈ created | appended | replaced。坏块抛错，不擅自修。
 */
export function applyBlock(p, l0, { root } = {}) {
  const target = safeTargetPath(p, { root })
  const cur = readTarget(target)
  const hit = cur.exists ? locate(cur.text) : null
  if (hit?.broken) {
    const err = new Error(`${p} 里有 macro-memory 的 begin 标记但没有 end（多半被手改坏），先修好或删掉那半块再跑`)
    err.code = 'MACRO_FENCE_BROKEN'
    throw err
  }
  const res = spliceBlock(cur.text, l0)
  if (res.text !== cur.text) writeTarget(target, res.text, cur.bom)
  return {
    path: p,
    action: res.action,
    chars: l0.length,
    bytes: Buffer.byteLength(res.text, 'utf8'),
    eol: detectEol(cur.text),
  }
}

/**
 * 摘块。`{ path, status, deleted, broken }`；status ∈ removed | absent | skipped。
 * 摘完只剩空白就删文件——只有当我们真的改动了它才删。
 */
export function removeBlock(p, { root } = {}) {
  const target = safeTargetPath(p, { root })
  const cur = readTarget(target)
  if (!cur.exists) return { path: p, status: 'absent', deleted: false, broken: false }
  const res = stripBlock(cur.text)
  if (res.broken) return { path: p, status: 'skipped', deleted: false, broken: true }
  if (!res.removed) return { path: p, status: 'absent', deleted: false, broken: false }
  if (looksEmpty(res.text)) {
    fs.unlinkSync(target)
    return { path: p, status: 'removed', deleted: true, broken: false }
  }
  writeTarget(target, res.text, cur.bom)
  return { path: p, status: 'removed', deleted: false, broken: false }
}

/** 只读检查：文件里有没有块、块是否完整——给 doctor / init 打印用。 */
export function inspectBlock(p, { root } = {}) {
  const target = safeTargetPath(p, { root })
  const cur = readTarget(target)
  if (!cur.exists) return { path: p, exists: false, has: false, broken: false }
  const hit = locate(cur.text)
  return { path: p, exists: true, has: Boolean(hit), broken: Boolean(hit?.broken), bytes: Buffer.byteLength(cur.text, 'utf8') + (cur.bom ? 3 : 0) }
}
