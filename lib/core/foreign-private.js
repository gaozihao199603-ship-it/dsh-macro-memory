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
 * 缓存 60 秒：星图本身按 12s 巡检增量建节点，private 变更晚一拍被挡与晚一拍可见
 * 同一量级；不缓存则每次工具调用都要开 N 个库，代价落在每一次记忆检索上。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const TTL_MS = 60_000
const cache = new Map()

function normDir(value) {
  return String(value ?? '')
    .replace(/[\\/]+$/, '')
    .toLowerCase()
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
  const now = Date.now()
  const hit = cache.get(key)
  if (hit && opts.fresh !== true && now - hit.at < TTL_MS) return hit.ids

  const ids = []
  try {
    const regFile = path.join(home, 'storages', 'workspace.json')
    const reg = JSON.parse(fs.readFileSync(regFile, 'utf8'))
    const table = reg?.tables?.workspaces
    for (const rec of Object.values(table && typeof table === 'object' ? table : {})) {
      const ws = String(rec?.path ?? '').trim()
      if (ws === '' || normDir(ws) === own) continue
      const file = path.join(ws, meowDir, 'memory.db')
      if (!fs.existsSync(file)) continue
      let db
      try {
        db = new DatabaseSync(file, { readOnly: true })
        for (const row of db.prepare("SELECT id FROM mem_owner WHERE scope = 'private'").all()) {
          const id = String(row?.id ?? '').trim()
          if (id !== '') ids.push(id)
        }
      } catch {
        /* 别人的库读不到就跳过：可见性降级成「与以前一样」，不能因此让调用失败 */
      } finally {
        try {
          db?.close()
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* 注册表不存在/格式变了：没有别的工作区可算，返回空名单 */
  }
  cache.set(key, { at: now, ids })
  return ids
}

/** 自检用：清掉缓存，免得改了夹具还读旧名单。 */
export function clearForeignPrivateCache() {
  cache.clear()
}
