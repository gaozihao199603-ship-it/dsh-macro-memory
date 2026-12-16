/**
 * [local-patch 2026-12-13 P158] 别的工作区的 private 条目。
 *
 * 为什么需要：星图（`vendor/dsh-memory-nebula/lib/host/sources.js` 的 `discoverStores`）
 * 会把**注册表里所有工作区**的 `memory.db` 都索引进同一张图，`nebula_recall` 默认
 * `crossWorkspace: true`——这是设计，带回来的应该是「别的项目里真正相关」的记忆。
 * 但可见性账（`mem_owner`）是**每个工作区各自一份**：当前工作区的 hidden 只看得到
 * 自己库里的 private 行，别的库里的 private 行没有 id 可挡，于是顺着星图扩散原样印给外人。
 *
 * 这一份只做一件事：把「别的工作区里 scope='private' 的 id」读出来，交给
 * `buildVisibility` 并进 hidden。判断口径与星图自己的发现口径一致（DSH_HOME 的
 * `storages/workspace.json`），但**不建库、不写盘**，库不存在就跳过。
 *
 * [local-patch 2026-12-13 P159] 缓存不用固定 TTL，而是按每个库的 `mtimeMs + size`
 * 认版本：注册表每次重读（可能有新工作区），库没变就复用上次读到的 id 名单，只有
 * 变了的库才重新打开。固定 TTL 会让「刚写成 private 的那条」在窗口内继续流出去，
 * 而按文件认版本既关掉这个窗口，也不会每次调用都开 N 个库。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const cache = new Map()

// [local-patch 2026-12-17 P478] 与 lib/macro/store.js normalizePathText 同口径：
// 同一工作区的 \ 与 /、./、..、重复/尾斜杠必须归一，否则会把自己的库当「别的工作区」，
// 把自己的 private 也并进 hidden，本人反而读不到自己的私密记忆。
function normDir(value) {
  let text = String(value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^([A-Za-z]):/, (_, drive) => drive.toLowerCase() + ':')
  if (text === '') return ''
  const unc = text.startsWith('//')
  let norm = path.posix.normalize(unc ? text.slice(2) : text)
  if (unc) norm = '//' + norm.replace(/^\/+/, '')
  else if (/^[a-z]:$/.test(norm)) norm += '/'
  if (norm.length > 1 && norm.endsWith('/') && !/^[a-z]:\/$/.test(norm) && norm !== '/') norm = norm.replace(/\/+$/, '')
  return norm.toLowerCase()
}

function fileVersion(file) {
  const parts = []
  for (const one of [file, `${file}-wal`]) {
    try {
      const st = fs.statSync(one)
      parts.push(`${st.mtimeMs}:${st.size}`)
    } catch {
      parts.push('-')
    }
  }
  return parts.join('|')
}

function readPrivateIds(file) {
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    const hasTable = (name) =>
      Boolean(db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
    const ids = new Set()
    const queries = []
    const hasMain = hasTable('mem_owner')
    if (hasMain) queries.push("SELECT id FROM mem_owner WHERE scope = 'private'")
    // [local-patch 2026-12-17 P469] 别的工作区归属写入失败时，P468 把 private 记进
    // mem_owner_lost；跨工作区读取也要认这张隔离表，否则该条仍会从星图扩散漏出去。
    // [local-patch 2026-12-17 P476] 隔离表是主表缺席时的兜底：主表已有这个 id（哪怕
    // 已改成 workspace/global）时，残留的隔离行不能继续把它当 private 藏住。
    if (hasTable('mem_owner_lost')) {
      queries.push(
        hasMain
          ? "SELECT l.id FROM mem_owner_lost l WHERE l.scope = 'private' AND NOT EXISTS (SELECT 1 FROM mem_owner m WHERE m.id = l.id)"
          : "SELECT id FROM mem_owner_lost WHERE scope = 'private'",
      )
    }
    for (const sql of queries) {
      for (const row of db.prepare(sql).all()) {
        const id = String(row?.id ?? '').trim()
        if (id !== '') ids.add(id)
      }
    }
    return [...ids]
  } finally {
    try {
      db?.close()
    } catch {
      /* ignore */
    }
  }
}

/**
 * @param {{home?: string, cwd?: string, meowDir?: string, fresh?: boolean}} opts
 * @returns {string[]} 别的工作区里 private 条目的 id
 */
export function foreignPrivateIds(opts = {}) {
  const home = String(opts.home ?? '').trim()
  const own = normDir(opts.cwd)
  const meowDir = String(opts.meowDir ?? '.dsh-meow').trim() || '.dsh-meow'
  if (home === '' || own === '') return []
  const key = `${home}\u0000${own}\u0000${meowDir}`
  const hit = cache.get(key)
  const files = new Map()

  let table = null
  try {
    const regFile = path.join(home, 'storages', 'workspace.json')
    const reg = JSON.parse(fs.readFileSync(regFile, 'utf8'))
    const raw = reg?.tables?.workspaces
    table = raw && typeof raw === 'object' ? raw : null
  } catch {
    /* 注册表不存在/格式变了：见下面 */
  }
  if (table === null) {
    // 注册表暂时读不出时不能清掉旧缓存：已经挡住的别处 private 要继续挡住。
    if (!hit) return []
    const stale = []
    for (const one of hit.files.values()) for (const id of one.ids) stale.push(id)
    return stale
  }

  const ids = []
  for (const rec of Object.values(table)) {
    const ws = String(rec?.path ?? '').trim()
    if (ws === '' || normDir(ws) === own) continue
    const file = path.join(ws, meowDir, 'memory.db')
    const version = fileVersion(file)
    const known = hit?.files?.get(file)
    let entry = null
    if (version === '|-') {
      // 库暂时不在：沿用上次名单，等它回来再重读。
      entry = known ?? null
    } else if (opts.fresh !== true && known && known.version === version) {
      entry = known
    } else {
      try {
        entry = { version, ids: readPrivateIds(file) }
      } catch {
        // 读失败保留旧版本条目（下次还会重试），同时继续沿用旧名单挡 private。
        entry = known ?? null
      }
    }
    if (!entry) continue
    files.set(file, entry)
    for (const id of entry.ids) ids.push(id)
  }
  cache.set(key, { files })
  return ids
}

/** 自检用：清掉缓存，免得改了夹具还读旧名单。 */
export function clearForeignPrivateCache() {
  cache.clear()
}
