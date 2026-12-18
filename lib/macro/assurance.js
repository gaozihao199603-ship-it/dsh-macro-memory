/**
 * [macro-memory P559] 证据等级：把「谁说的」与「核验到什么程度」留在库里。
 *
 * 这张旁表不判断事实真假，也不把调用方的声明变成可信认证。它记录四件事：
 * 等级、当时的依据、绑定正文的指纹、每次变化的旧新等级。正文一改，旧依据就不再自动沿用。
 * 读侧只查已有库，绝不为了展示证据等级而建库或建表。
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import * as Meow from '../../vendor/meow-memory/lib/index.js'
import { contentHashOf } from './anchors.js'

export const EVIDENCE_LEVELS = ['reported', 'candidate', 'verified', 'disputed']
export const EVIDENCE_REF_MAX = 240
const TABLE = 'memory_evidence'
const LOG = 'memory_evidence_log'
const KEEP_LOG = 20
const LABELS = {
  reported: 'agent自报',
  candidate: '待证候选',
  verified: '已核验',
  disputed: '已被反驳或纠正',
}
const DDL = [
  `CREATE TABLE IF NOT EXISTS ${TABLE} (
    memory_id TEXT PRIMARY KEY,
    grade TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT '',
    hash TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ${LOG} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memory_id TEXT NOT NULL,
    from_grade TEXT NOT NULL DEFAULT '',
    to_grade TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    hash TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
]

export function normalizeEvidenceLevel(raw) {
  if (typeof raw !== 'string') return ''
  const level = raw.trim().toLowerCase()
  return EVIDENCE_LEVELS.includes(level) ? level : ''
}

/** 没有明确声明时：自动写下的经验先当候选；其他陈述先记作写它的 agent 自报。 */
export function seedEvidenceLevel(level) {
  return level === 'lesson' ? 'candidate' : 'reported'
}

export function evidenceLabel(grade) {
  return LABELS[String(grade ?? '')] ?? '未记录'
}

function cleanRef(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (s === '') return ''
  return s.length > EVIDENCE_REF_MAX ? `${s.slice(0, EVIDENCE_REF_MAX - 1)}…` : s
}

function dbFile(workspace, dir) {
  return join(workspace, dir, 'memory.db')
}

function existing(workspace, dir) {
  return typeof workspace === 'string' && workspace !== '' && existsSync(dbFile(workspace, dir))
}

function readyDb(workspace, dir) {
  const db = Meow.getDb(workspace, dir)
  for (const ddl of DDL) db.p(ddl).run()
  return db
}

function whyOf(error) {
  const s = error instanceof Error ? error.message : String(error)
  return s.replace(/\s+/g, ' ').trim().slice(0, 160)
}

/** 只读证据行；没有库、没有这张旁表、没有这条记录都只是「存量没有」。 */
export function readEvidence({ workspace = '', dir = '.dsh-meow', id = '' } = {}) {
  const want = String(id ?? '').trim()
  if (want === '' || !existing(workspace, dir)) return { row: null, missing: 'no-db', error: '' }
  try {
    const opened = Meow.readDb(workspace, dir)
    if (!opened.p) return { row: null, missing: 'no-db', error: '' }
    const got = opened.db.p(`SELECT memory_id, grade, ref, hash, updated_at FROM ${TABLE} WHERE memory_id = ?`).get(want)
    if (!got) return { row: null, missing: 'not-found', error: '' }
    return {
      row: {
        id: String(got.memory_id ?? ''),
        grade: String(got.grade ?? ''),
        ref: typeof got.ref === 'string' ? got.ref : '',
        hash: String(got.hash ?? ''),
        at: Number(got.updated_at ?? 0),
      },
      missing: '',
      error: '',
    }
  } catch (error) {
    const why = whyOf(error)
    if (/no such table/i.test(why)) return { row: null, missing: 'no-table', error: '' }
    return { row: null, missing: 'read-failed', error: why }
  }
}

/**
 * 落一条证据记录。显式 grade 用于写入时声明或 memory_update 的核验/纠错；
 * grade 省略表示按正文内容自动维护：首次给默认等级，正文指纹变了就退回默认，绝不沿用旧核验。
 */
export function saveEvidence({
  workspace = '',
  dir = '.dsh-meow',
  id = '',
  content = '',
  level = '',
  grade = null,
  ref = null,
  reason = 'write',
  at = Date.now(),
} = {}) {
  const want = String(id ?? '').trim()
  if (want === '' || typeof content !== 'string' || content.length === 0) return { ok: false, why: '缺少完整的记忆 id 或正文' }
  const hash = contentHashOf(content)
  const found = readEvidence({ workspace, dir, id: want })
  if (found.missing === 'read-failed') return { ok: false, why: `旧的证据记录读不出来：${found.error}` }
  const prev = found.row
  const explicit = grade !== null && grade !== undefined
  let next
  if (explicit) {
    const g = normalizeEvidenceLevel(grade)
    if (g === '') return { ok: false, why: 'evidence_level 形状不对' }
    let r = cleanRef(ref)
    if ((g === 'verified' || g === 'disputed') && r === '') {
      if (prev && prev.grade === g && prev.hash === hash && prev.ref !== '') r = prev.ref
      else return { ok: false, why: `${g === 'verified' ? '已核验' : '已被反驳或纠正'}必须同时记下依据 evidence_ref` }
    }
    next = { grade: g, ref: r, hash, why: reason }
  } else {
    if (prev && prev.hash === hash) return { ok: true, changed: false, row: prev, previous: prev, demoted: false }
    next = { grade: seedEvidenceLevel(level), ref: '', hash, why: prev ? 'content_changed' : reason }
  }
  if (prev && prev.grade === next.grade && prev.ref === next.ref && prev.hash === hash) {
    return { ok: true, changed: false, row: prev, previous: prev, demoted: false }
  }
  const stamp = Number(at) || Date.now()
  const row = { id: want, grade: next.grade, ref: next.ref, hash, at: stamp }
  let db
  try {
    db = readyDb(workspace, dir)
    db.p('BEGIN IMMEDIATE').run()
    db.p(
      `INSERT INTO ${TABLE} (memory_id, grade, ref, hash, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(memory_id) DO UPDATE SET grade = excluded.grade, ref = excluded.ref, hash = excluded.hash, updated_at = excluded.updated_at`,
    ).run(want, row.grade, row.ref, row.hash, stamp)
    db.p(
      `INSERT INTO ${LOG} (memory_id, from_grade, to_grade, ref, reason, hash, at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(want, prev?.grade ?? '', row.grade, row.ref, next.why, hash, stamp)
    db.p(
      `DELETE FROM ${LOG} WHERE memory_id = ? AND id NOT IN (SELECT id FROM ${LOG} WHERE memory_id = ? ORDER BY id DESC LIMIT ?)`,
    ).run(want, want, KEEP_LOG)
    db.p('COMMIT').run()
    return { ok: true, changed: true, row, previous: prev ?? null, demoted: Boolean(prev && !explicit && prev.hash !== hash) }
  } catch (error) {
    if (db) {
      try { db.p('ROLLBACK').run() } catch {}
    }
    return { ok: false, why: whyOf(error) }
  }
}

/** 宏层写入回执：显式声明或降级重要等级时要说清楚；自动记默认等级不额外刷回执。 */
export function evidenceSavedNote(saved, { explicit = false } = {}) {
  if (!saved?.ok) return `证据等级这次没记上（${saved?.why || '旁表写入失败'}）。正文本身已经处理；在修好并重记等级之前，别把这条的旧等级或缺少等级当成已经核验。`
  if (!saved.changed) return explicit ? `证据等级没有变化：仍是「${evidenceLabel(saved.row.grade)}」${saved.row.ref ? `（依据：${saved.row.ref}）` : ''}，绑定正文 ${saved.row.hash}。` : ''
  const row = saved.row
  const basis = row.ref ? `（依据：${row.ref}）` : ''
  if (saved.demoted) {
    return `正文已改，原证据等级「${evidenceLabel(saved.previous?.grade)}」没有自动沿用：现在记为「${evidenceLabel(row.grade)}」。要恢复已核验，请对当前正文重新附证据依据并用 memory_update 明确设 evidence_level。`
  }
  return `证据等级已记：「${evidenceLabel(row.grade)}」${basis}，绑定正文 ${row.hash}。`
}

/** 读侧只印事实与限度：等级是宏层记录，不是外部认证；正文变了就不继续替新版作证。 */
export function evidenceNote({ workspace = '', dir = '.dsh-meow', id = '', content = null } = {}) {
  const got = readEvidence({ workspace, dir, id })
  if (got.missing === 'read-failed') return `证据等级这次没读到（${got.error}）；不要因为没显示等级就把旧证据记录当作仍有效。`
  if (!got.row) return ''
  const row = got.row
  const label = evidenceLabel(row.grade)
  const basis = row.ref ? `，依据：${row.ref}` : ''
  if (typeof content !== 'string') {
    return `证据记录（当前版，未替这次回溯作证）：${label}${basis}，绑定正文 ${row.hash}；这次读的是历史版本，当前证据不能直接套到旧版上。`
  }
  const now = contentHashOf(content)
  if (now !== row.hash) {
    return `证据记录已过期：原等级「${label}」${basis}绑定正文 ${row.hash}，当前正文是 ${now}；那条依据不再自动适用于这一版，需要重新核验。`
  }
  if (row.grade === 'reported') return `证据等级：agent自报（尚未独立核验${basis}），绑定正文 ${now}。`
  if (row.grade === 'candidate') return `证据等级：待证候选（先当线索，经用户纠正或独立复测后再升级${basis}），绑定正文 ${now}。`
  if (row.grade === 'verified') return `证据等级：已核验${basis}，只对当前正文 ${now} 有效。`
  if (row.grade === 'disputed') return `证据等级：已被反驳或纠正${basis}，别再当现行结论；关联正文 ${now}。`
  return `证据等级记录的值无法识别（${row.grade || '空'}），不要把它当作已核验。`
}
