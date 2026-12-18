import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { redactText } from './redact.js'
import { dirKeyOf, macroHome } from './store.js'

export const INBOX_MAX_PENDING = 16
export const INBOX_MAX_ENTRIES = 48
export const INBOX_EXCERPT_MAX = 240
export const EXPERIENCE_KINDS = ['correction', 'decision', 'verification']

const MAX_RAW = 12000
const MIN_CHARS = 6
const NEGATIVE_OUTCOME = /没有(?:通过|成功|修好|解决)|未(?:通过|成功|修复|解决)|不算(?:通过|成功)|仍然?(?:失败|报错|出错)|还是(?:失败|报错|出错)|失败了|报错了|修不好/

function normalizeRaw(input) {
  if (typeof input !== 'string') return ''
  return input.normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim()
}

/** 只认用户明确给出的长期决定、纠正或已验证结果；普通聊天、提问和含糊打算都不收。 */
export function classifyExperience(input) {
  const normalized = normalizeRaw(input)
  if (normalized.length < MIN_CHARS || normalized.length > MAX_RAW) return null
  if (/[?？]$/.test(normalized)) return null
  if (/^(?:不对|错了|继续|好的|可以|行|嗯)[。！!，,.\s]*$/.test(normalized)) return null
  if (/不对|错了|搞错|记错|说错|写错|纠正|更正/.test(normalized)) return { kind: 'correction', text: normalized }
  if (/已经?修好|修复完成|已经?修复|已经?解决|全部通过|验证通过|复测通过|实测通过|回归测试.{0,18}通过|测试.{0,12}通过|跑通了/.test(normalized) && !NEGATIVE_OUTCOME.test(normalized)) return { kind: 'verification', text: normalized }
  if (/我决定|决定了|以后就|以后都|今后就|今后都|长期采用|以后采用|今后采用|改为主用/.test(normalized) && !/可能|也许|考虑|试试|看看|想想|不知道|随便/.test(normalized)) return { kind: 'decision', text: normalized }
  return null
}

function clip(text, max) {
  return Array.from(text).slice(0, max).join('')
}

function fingerprintOf(text) {
  const compact = text.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[\p{P}\p{S}\s]/gu, '')
  return createHash('sha256').update(compact).digest('hex')
}

function sanitize(text) {
  const normalized = normalizeRaw(text)
  if (normalized.length < MIN_CHARS || normalized.length > MAX_RAW) return null
  const masked = redactText(normalized, { mode: 'mask' }).text.replace(/\s+/g, ' ').trim()
  if (masked.length === 0) return null
  return { text: clip(masked, INBOX_EXCERPT_MAX), fingerprint: fingerprintOf(masked) }
}

export function experienceInboxPath(workspace) {
  const abs = resolve(String(workspace ?? ''))
  return join(macroHome(), 'experience-inbox', `${dirKeyOf(abs, { path: true, max: 72 })}.json`)
}

function emptyState() { return { version: 1, entries: [] } }

function readState(workspace) {
  if (typeof workspace !== 'string' || workspace.trim() === '') return { ok: false, error: '缺少工作区路径', state: null }
  const file = experienceInboxPath(workspace)
  if (!existsSync(file)) return { ok: true, state: emptyState(), exists: false, file }
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries) || parsed.entries.some((e) => !e || typeof e !== 'object' || typeof e.id !== 'string' || typeof e.status !== 'string')) return { ok: false, error: '收件箱文件结构不对，原文件未动', state: null, file }
    return { ok: true, state: { version: 1, entries: parsed.entries }, exists: true, file }
  } catch (err) {
    return { ok: false, error: `收件箱读不出来，原文件未动：${String(err?.message ?? err)}`, state: null, file }
  }
}

function writeState(file, state) {
  const dir = join(file, '..')
  mkdirSync(dir, { recursive: true })
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(temp, file)
  } catch (err) {
    try { unlinkSync(temp) } catch {}
    throw err
  }
}

export function readExperienceInbox(workspace) {
  const opened = readState(workspace)
  if (!opened.ok) return { ok: false, error: opened.error, path: opened.file, entries: [], pending: 0, accepted: 0, rejected: 0 }
  const entries = opened.state.entries.map((e) => ({ ...e }))
  return { ok: true, path: opened.file, entries, pending: entries.filter((e) => e.status === 'pending').length, accepted: entries.filter((e) => e.status === 'accepted').length, rejected: entries.filter((e) => e.status === 'rejected').length }
}

export function offerExperience({ workspace, text, kind = '', eventId = '', time = Date.now() } = {}) {
  const chosen = EXPERIENCE_KINDS.includes(kind) ? kind : classifyExperience(text)?.kind
  if (!chosen) return { ok: true, added: false, reason: 'not-durable' }
  const cleaned = sanitize(text)
  if (!cleaned) return { ok: true, added: false, reason: 'not-durable' }
  const opened = readState(workspace)
  if (!opened.ok) return { ok: false, added: false, reason: 'unreadable', error: opened.error }
  const state = opened.state
  const duplicate = state.entries.find((e) => e.fingerprint === cleaned.fingerprint)
  if (duplicate) return { ok: true, added: false, reason: 'duplicate', entry: { ...duplicate } }
  const pending = state.entries.filter((e) => e.status === 'pending').length
  if (pending >= INBOX_MAX_PENDING) return { ok: false, added: false, reason: 'pending-full' }
  if (state.entries.length >= INBOX_MAX_ENTRIES) {
    const oldestResolved = state.entries.findIndex((e) => e.status !== 'pending')
    if (oldestResolved < 0) return { ok: false, added: false, reason: 'ledger-full' }
    state.entries.splice(oldestResolved, 1)
  }
  const entry = {
    id: randomUUID(), kind: chosen, text: cleaned.text, fingerprint: cleaned.fingerprint, status: 'pending', origin: 'user',
    eventId: clip(String(eventId ?? '').replace(/[\u0000-\u001f\u007f]/g, ''), 128), receivedAt: Number.isFinite(time) ? time : Date.now(),
  }
  state.entries.push(entry)
  try { writeState(opened.file, state) } catch (err) { return { ok: false, added: false, reason: 'write-failed', error: String(err?.message ?? err) } }
  return { ok: true, added: true, entry: { ...entry } }
}

export function decideExperience({ workspace, id, status, memoryId = '', reason = '' } = {}) {
  if (status !== 'accepted' && status !== 'rejected') return { ok: false, error: '只能标记待审条目为 accepted 或 rejected' }
  if (typeof id !== 'string' || id.trim() === '') return { ok: false, error: '缺少候选 ID' }
  if (status === 'accepted' && (typeof memoryId !== 'string' || memoryId.trim() === '')) return { ok: false, error: '接受前必须先取得正式记忆 ID' }
  const opened = readState(workspace)
  if (!opened.ok) return { ok: false, error: opened.error }
  const entry = opened.state.entries.find((e) => e.id === id)
  if (!entry) return { ok: false, error: '收件箱里没有这个候选' }
  if (entry.status !== 'pending') return { ok: false, error: '这个候选已经结案', entry: { ...entry } }
  entry.status = status
  entry.decidedAt = Date.now()
  if (status === 'accepted') entry.memoryId = memoryId.trim()
  else entry.reason = clip(redactText(String(reason ?? ''), { mode: 'mask' }).text.replace(/\s+/g, ' ').trim(), 160)
  try { writeState(opened.file, opened.state) } catch (err) { return { ok: false, error: `候选状态没写下去：${String(err?.message ?? err)}` } }
  return { ok: true, entry: { ...entry } }
}

export function createExperienceInbox({ ctx, getCfg = () => ({}), logger = console } = {}) {
  if (!ctx || typeof ctx.on !== 'function') return () => {}
  const dispose = ctx.on('session/event', (session, event) => {
    try {
      const cfg = getCfg?.() ?? {}
      if (!(cfg.experienceInbox === undefined || cfg.experienceInbox === true || cfg.experienceInbox === 'on')) return
      const header = session?.header
      if (!header || typeof header.cwd !== 'string' || header.cwd.trim() === '' || header.origin === 'subagent') return
      if (event?.type !== 'user/message') return
      const data = event.data
      if (!data || data.source?.kind !== 'user' || !Array.isArray(data.content)) return
      const text = data.content.filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n')
      const found = classifyExperience(text)
      if (!found) return
      const offered = offerExperience({ workspace: header.cwd, text, kind: found.kind, eventId: event.id, time: event.time })
      if (!offered.added && offered.reason !== 'duplicate') logger?.debug?.(`experience-inbox: ${offered.reason}`)
    } catch { /* 候选采集不能挡住宿主消息事件 */ }
  })
  return typeof dispose === 'function' ? dispose : () => {}
}
