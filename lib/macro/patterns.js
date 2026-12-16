// [local-patch 2026-12-16 P431] lesson 模式标签：把「同一个坑反复出现」变成可检索、可提名的信号。
// 不自建旁表：pattern:<key> 就存在 lesson 的 keywords 里，导出/导入/检索天然带着它；
// 复发计数按当前工作区 active lesson 的 source_session 去重，只读、只提名，不自动改层级。
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { withReadOnly } from './snapshot.js'
import { hiddenHit } from './shared.js'

export const PATTERN_PREFIX = 'pattern:'
export const PATTERN_KEY_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/
export const PATTERN_CANDIDATE_ROWS = 3
export const PATTERN_CANDIDATE_TASKS = 2

/** 归一 pattern_key：去首尾空格、转小写，只认 2–40 位 kebab-case ASCII。 */
export function normalizePatternKey(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'shape', key: '' }
  const key = raw.trim().toLowerCase()
  if (key.length === 0) return { ok: false, reason: 'empty', key: '' }
  if (!PATTERN_KEY_RE.test(key)) return { ok: false, reason: 'invalid', key: '' }
  return { ok: true, reason: '', key }
}

export function patternKeywordOf(key) {
  return `${PATTERN_PREFIX}${key}`
}

/** 从一行 keywords 里取出所有合法 pattern 键（去重、保持出现顺序）。 */
export function patternKeysOfKeywords(keywords) {
  const out = []
  for (const one of Array.isArray(keywords) ? keywords : []) {
    if (typeof one !== 'string') continue
    const text = one.trim().toLowerCase()
    if (!text.startsWith(PATTERN_PREFIX)) continue
    const parsed = normalizePatternKey(text.slice(PATTERN_PREFIX.length))
    if (parsed.ok && !out.includes(parsed.key)) out.push(parsed.key)
  }
  return out
}

/**
 * 数当前工作区 active lesson 的 pattern 复发。返回按条数降序的列表；
 * 每条含 { key, total, tasks, ids }，tasks 是不同非空 source_session 的个数。
 * 别人的 private 行按 hidden 账过滤，既不计入也不出现在 ids 里。
 */
export function collectPatternStats({ workspace = '', dir = '.dsh-meow', hidden = null } = {}) {
  if (!workspace) return { status: 'no-workspace', error: '', patterns: [] }
  const file = join(workspace, dir || '.dsh-meow', 'memory.db')
  if (!existsSync(file)) return { status: 'no-db', error: '', patterns: [] }
  let read
  try {
    read = withReadOnly(file, (db) => {
      let rows
      try {
        rows = db
          .prepare(
            `SELECT id, keywords, COALESCE(source_session, '') AS source_session
               FROM lesson
              WHERE COALESCE(status, 'active') = 'active' AND keywords LIKE ?`,
          )
          .all(`%${PATTERN_PREFIX}%`)
      } catch (e) {
        if (/no such table/i.test(String(e?.message ?? e))) return { missing: true, map: new Map() }
        throw e
      }
      const map = new Map()
      for (const row of rows) {
        const id = String(row.id ?? '')
        if (id === '' || hiddenHit(hidden, id)) continue
        let keywords
        try {
          keywords = JSON.parse(String(row.keywords ?? '[]'))
        } catch {
          continue
        }
        const sessions = String(row.source_session ?? '').trim()
        for (const key of patternKeysOfKeywords(keywords)) {
          let one = map.get(key)
          if (!one) {
            one = { key, total: 0, ids: [], sessions: new Set() }
            map.set(key, one)
          }
          one.total += 1
          one.ids.push(id)
          if (sessions !== '') one.sessions.add(sessions)
        }
      }
      return { missing: false, map }
    })
  } catch (e) {
    return { status: 'error', error: String(e?.message ?? e), patterns: [] }
  }
  if (read.status !== 'ok') return { status: read.status, error: String(read.error ?? ''), patterns: [] }
  if (read.value?.missing) return { status: 'no-table', error: '', patterns: [] }
  const patterns = [...(read.value?.map?.values() ?? [])]
    .map((p) => ({ key: p.key, total: p.total, tasks: p.sessions.size, ids: p.ids }))
    .sort((a, b) => b.total - a.total || b.tasks - a.tasks || a.key.localeCompare(b.key))
  return { status: 'ok', error: '', patterns }
}

export function isPatternCandidate(one) {
  return Boolean(one) && one.total >= PATTERN_CANDIDATE_ROWS && one.tasks >= PATTERN_CANDIDATE_TASKS
}

/** 写入后的一行进度：没到阈值只说数，够了只提名，不自动改层级。 */
export function patternProgressNote({ key, status = 'ok', error = '', total = 0, tasks = 0 } = {}) {
  const tag = patternKeywordOf(key)
  if (status !== 'ok') {
    return `- 🧭 模式 ${tag} 已写进关键词；复发次数这次没读成（${status}${error ? `：${error}` : ''}），下次用 memory_audit(scope:"patterns") 再看。`
  }
  if (total <= 0) {
    return `- 🧭 模式 ${tag} 已写进关键词；这次没在库里数到它，下次用 memory_audit(scope:"patterns") 再看。`
  }
  const base = `- 🧭 模式 ${tag}：当前 ${total} 条 lesson（跨 ${tasks} 个会话）。`
  if (total >= PATTERN_CANDIDATE_ROWS && tasks >= PATTERN_CANDIDATE_TASKS) {
    return (
      base +
      `\n  已够「晋升 rules」候选（≥${PATTERN_CANDIDATE_ROWS} 条且跨 ≥${PATTERN_CANDIDATE_TASKS} 个会话）：` +
      '先 memory_audit(scope:"patterns") 或 memory_read 核对同一模式，再由人决定是否另写一条 rules；这里只提名，没自动改层级。'
    )
  }
  return base + `（晋升候选要 ≥${PATTERN_CANDIDATE_ROWS} 条且跨 ≥${PATTERN_CANDIDATE_TASKS} 个会话）`
}
