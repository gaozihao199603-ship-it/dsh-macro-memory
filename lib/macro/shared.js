/**
 * 8 个统一工具共用的东西：枚举、输出形状、取值小工具。
 *
 * 单独一个文件是为了让 `defs/*.js` 各自只依赖它和 `linkflow.js`，
 * 谁也不会反向依赖装配器 `tools.js`，加工具时不用动别人的 import（DESIGN §16）。
 */
import * as Meow from '../../vendor/meow-memory/lib/index.js'

/** 以 meow 导出为准；vendor 换版本时不会因为枚举漂移而注册失败。 */
export const LEVELS =
  Array.isArray(Meow.LEVELS) && Meow.LEVELS.length > 0
    ? Meow.LEVELS
    : ['soul', 'user', 'rules', 'fact', 'lesson', 'topic', 'project']

export const PROJECT_SUBCATEGORIES =
  Array.isArray(Meow.PROJECT_SUBCATEGORIES) && Meow.PROJECT_SUBCATEGORIES.length > 0
    ? Meow.PROJECT_SUBCATEGORIES
    : ['overview', 'structure', 'decisions', 'quotes', 'ops', 'todo']

/** 所有统一工具都吐纯文本：模型读得懂，也没必要为 9 个工具各设计一套结构化输出。 */
export const TEXT_OUT = {
  schema: { type: 'string' },
  render: (_args, value) => [
    { type: 'text', text: typeof value === 'string' ? value : safeJson(value) },
  ],
}

// [local-patch 2026-12-13 P137] 可见性账里存的是 8 位短 id，层表里是全长，按前缀认——与 meow 的 isHidden 同口径。
// 待补队列、错边账这类「工作区级/全局」的记录都要过这一道，否则别人 private 的 id 会被印到别人的回执里。
export function hiddenHit(hidden, id) {
  if (hidden === null || hidden === undefined) return false
  const s = String(id ?? '')
  if (s === '') return false
  // [local-patch 2026-12-13 P142] 两份账的 id 长短不一：可见性账存全长，错边账只存 8 位前缀。
  // 以前只认「给的是全长、账里是前缀」这一个方向，于是短 id 一律判成「不隐藏」。两个方向都认。
  const hit = (one) => {
    const full = String(one ?? '')
    if (full === '') return false
    return s.startsWith(full) || (s.length >= 8 && full.startsWith(s))
  }
  if (typeof hidden.has === 'function') {
    if (hidden.has(s)) return true
    for (const one of hidden) if (hit(one)) return true
    return false
  }
  if (Array.isArray(hidden)) return hidden.some((one) => s === String(one) || hit(one))
  return false
}

// [local-patch 2026-12-14 P167] 「给了但形状不对」与「没给」是两件事：先前的空串兜底把
// `query: 123`、`action: ['link']` 都说成「没给」，调用方会照着去补一个它其实已经写过的字段。
export function shapeOf(raw) {
  if (Array.isArray(raw)) {
    const head = raw.slice(0, 3).map((one) => `"${String(one)}"`).join('、')
    return raw.length > 3 ? `数组（${head} 等 ${raw.length} 项）` : `数组（${head}）`
  }
  return typeof raw
}

export function shapeArgError(tool, field, raw, did = '什么都没做') {
  return new Error(
    `${tool}：${field} 要给成字符串，你给的是 ${shapeOf(raw)}——这跟「没给」不是一回事，这次${did}。`,
  )
}

// [local-patch 2026-12-14 P183] 布尔开关以前用 `=== false` / `!== false` 判：字符串 "false" 是真值，
// 于是「关掉」被当成「打开」，`history:"true"` 又被当成「没要历史」——静默反着做。
const BOOL_WORDS = new Map([
  ['true', true], ['1', true], ['yes', true], ['on', true],
  ['false', false], ['0', false], ['no', false], ['off', false],
])

/** 布尔参数：认 true/false 与明确的 true/false/1/0/yes/no/on/off；含糊的值直接说清，不猜。 */
export function boolArg(tool, field, raw, fallback = false) {
  if (raw === undefined || raw === null) return fallback
  if (raw === true || raw === false) return raw
  if (typeof raw === 'string') {
    const hit = BOOL_WORDS.get(raw.trim().toLowerCase())
    if (hit !== undefined) return hit
  }
  throw new Error(
    `${tool}：${field} 要给成布尔值（true / false），你给的是 ${shapeOf(raw)}——这跟「没给」不是一回事，这次没照它做。`,
  )
}

export function safeJson(value) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

/** 只把调用方真的给过的参数转给子插件——别用 undefined 覆盖 vendor 的默认值。 */
export function pick(source, keys) {
  const out = {}
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key]
  }
  return out
}

/**
 * [macro-fusion 0.2.62] 条数类参数的唯一出口：给多少就照办多少，改过了就得说出口。
 *
 * 以前 memory_read 里是「三元给默认 + `Number()`」后面接一句
 * `if (!Number.isFinite(want) || want <= 0) return said`：非数字、负数、0 三种情况
 * 一起被压成「这次没有邻居段」，读的人只会以为这条记忆压根没有邻居（DESIGN §72）。
 *
 * 约定：
 * - 没给（undefined / null / 空串）→ 默认值，不说话；
 * - 给了 0 → 照办 0（0 是什么意思由调用方定义），不说话；
 * - 非数字 / 负数 → 回默认值，并把原值和原因写出来；
 * - 非整数 → 抹掉小数，并说清「少掉的那半条不是你给的条件」；
 * - 超出上界 → 夹到上界，并说清「结果是被改过的条件算出来的」。
 */
export function countParam(name, raw, { min = 0, max = Number.POSITIVE_INFINITY, def } = {}) {
  if (raw === undefined || raw === null) return { value: def, note: '' }
  if (typeof raw === 'string' && raw.trim() === '') return { value: def, note: '' }
  // [local-patch 2026-12-14 P186] Number(true)=1、Number(['3'])=3：布尔和数组被悄悄当成条数
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    return { value: def, note: `${name} 要给成数字（条数），你给的是 ${shapeOf(raw)}——这次按默认 ${def} 条算，不是你给的那个。` }
  }
  const n = Number(raw)
  if (!Number.isFinite(n)) {
    return {
      value: def,
      note: `${name} 给的是「${String(raw)}」，不是数字——这次按默认 ${def} 条算，不是你给的那个。`,
    }
  }
  if (n < 0) {
    return {
      value: def,
      note: `${name} 给的是「${n}」，是负数——条数没有「从后往前数」这回事，这次按默认 ${def} 条算。`,
    }
  }
  if (n === 0) return { value: 0, note: '' }
  const whole = Math.floor(n)
  const clamped = Math.max(min, Math.min(max, whole))
  const bits = []
  if (whole !== n) bits.push(`条数只能是整数，这次按 ${clamped} 条算——少掉的那半条不是你给的条件`)
  if (clamped !== whole) {
    bits.push(`超出 ${min}–${max}，这次按 ${clamped} 条算——结果是被改过的条件算出来的，不是你给的那个`)
  }
  if (bits.length === 0) return { value: whole, note: '' }
  return { value: clamped, note: `${name} 给的是「${n}」，${bits.join('；')}。` }
}

/** 从星图 inspect 文本里只取「连接到的记忆」那一段，避免与 meow 的正文重复。 */
export function neighborSection(text, marker = '## 连接到的记忆') {
  if (typeof text !== 'string') return ''
  const at = text.indexOf(marker)
  if (at < 0) return ''
  return text.slice(at).trim()
}

/**
 * [macro-fusion 0.2.77] 邻居段没拿到时的那句话。
 * 以前 read.js 只写 `section ? said + '\n\n' + section : said`：星图失败或回执改了格式时，
 * 那句解释被整段丢掉，读者只看得到正文——于是把「没带到」读成「这条记忆没有邻居」。
 * 三种情况要说三种话，这里只认「段在不在」和「这一问查成没查成」，
 * 不接收星图原文（内部错误不该原样甩给模型）。
 */
export function neighborGapNote(section, reachable, raw = '') {
  if (typeof section === 'string' && section.trim().length > 0) return ''
  if (!reachable) {
    return '星图这次没答上来（这一问没查成），所以邻居一条都没带到——这不是「这条记忆没有邻居」。'
  }
  const said = String(raw ?? '')
  // 星图答上来了，但答的是「没这条记忆」：那是第三种情况，不能套「格式变了」。
  if (/星图里没有|图是空的|还没有节点/.test(said)) {
    return '星图这次没查到这条记忆（可能刚写还没入图，也可能 id 不对），所以没有邻居段——这不是「它没有邻居」。'
  }
  return '星图的回执里没有「连接到的记忆」这一段（多半是它改了格式），所以这次邻居没带到——这不是「这条记忆没有邻居」。'
}
