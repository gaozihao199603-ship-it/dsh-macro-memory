/**
 * [macro-memory 0.51.4] 星图节点的本地条件过滤。
 *
 * 病：`memory_search` 带 `project` / `level` / `status` / `days` 时，旧实现直接把星图扩散
 * 整条关掉——星图节点没有这些字段，硬合进来会让别的项目混进「只看这个项目」的结果。
 * 可这一刀切得太宽：项目内跨会话的关联本来正是星图最值钱的地方，用户一加项目过滤就全丢了。
 *
 * 做法：先照常扩散，再拿节点的 `level + id` 回本地库查一次 `project/status/created_at`，
 * 用和本地检索同一套条件筛节点。查不到行的节点一律排除——「证明不了它属于这个项目」
 * 不能当成「它属于这个项目」。过滤完再走原来的 RRF 融合。
 *
 * 边界：
 *   - 只读，不建库、不写库；
 *   - 只在本地库能核对时启用；库打不开就退回旧行为（不扩散），绝不混入未核对节点；
 *   - `project` 语义与引擎 `projectCovers` 一致：全局/无归属条目对所有项目可见。
 */
import { uidOf } from './fusion.js'
import { isGlobalProject } from '../../vendor/meow-memory/lib/index.js'

/** 四个只存在于本地库、星图节点本身没有的过滤条件。 */
export const GRAPH_FILTER_KEYS = ['level', 'project', 'status', 'days']

/** 七层表名白名单：拼进 SQL 前必须先过这里，绝不把节点里的字符串直接当表名。 */
export const GRAPH_LEVELS = ['soul', 'user', 'project', 'fact', 'lesson', 'topic', 'rules']


function splitList(raw) {
  if (Array.isArray(raw)) {
    return raw.map((one) => String(one).trim()).filter((one) => one !== '')
  }
  return String(raw ?? '')
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '')
}

/** 把工具参数收成一套过滤条件；没给任何条件时 `active=false`。 */
export function graphFiltersOf(args = {}) {
  const level = splitList(args?.level)
  const project = splitList(args?.project)
  const statusRaw = splitList(args?.status)
  // status=all 是「不筛」，不是「筛一个叫 all 的状态」；与本地 filterSearchable 同口径。
  const status = statusRaw.some((one) => one.toLowerCase() === 'all') ? [] : statusRaw
  // [local-patch 2026-12-14 P214] 与 meow 的 coerceNumber 同口径：布尔和数组不是数字
  // （Number(true)===1 会让尾注说 days=1 生效，和 meow 的「过滤没生效」自相矛盾）。
  const daysRaw = args?.days
  const daysNum = typeof daysRaw === 'number'
    ? daysRaw
    : typeof daysRaw === 'string' && daysRaw.trim() !== '' ? Number(daysRaw) : NaN
  const days = Number.isFinite(daysNum) && daysNum > 0 ? daysNum : 0
  const active = level.length > 0 || project.length > 0 || status.length > 0 || days > 0
  const label = [
    project.length > 0 ? `project=${project.join('、')}` : '',
    level.length > 0 ? `level=${level.join('、')}` : '',
    status.length > 0 ? `status=${status.join('、')}` : '',
    days > 0 ? `days=${days}` : '',
  ]
    .filter((one) => one !== '')
    .join(' / ')
  return { active, level, project, status, days, label }
}

/**
 * 项目归属是否覆盖查询里的任一项目。
 *
 * 与引擎 `projectCovers` 对齐：空归属与全局标记（含 promptLang 自定义的 project.global）
 * 对任何项目都可见；多值项目名按英文逗号拆，命中任一即可。全局判断复用 vendor 的
 * `isGlobalProject`，自定义语言包里的全局标记才不会漏判。
 */
export function projectCoversAny(field, names = []) {
  if (!Array.isArray(names) || names.length === 0) return true
  const raw = field === null || field === undefined ? '' : String(field).trim()
  if (raw === '' || isGlobalProject(raw)) return true
  // [local-patch 2026-12-16 P353] 混合项目里的全局标记不是项目成员（与 P345/P347 同口径）；
  // 只有整串就是全局标记才在上一步放行，别让查询「全局」误收 alpha,全局。
  const own = raw
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '' && !isGlobalProject(one))
  return own.some((one) => names.includes(one))
}

/**
 * 按本地条件筛星图节点。
 *
 * @param {Array<{level:string,id:string}>} nodes
 * @param {{filters:object, rows:Map<string,object>, now?:number}} opts
 *   `rows` 的键是 `${level}\0${uid}`；值至少含 `project/status/created_at`。
 * @returns {{nodes:Array, dropped:object, total:number}}
 */
export function filterGraphNodes(nodes, { filters, rows, now = Date.now() } = {}) {
  const f = filters?.active === true ? filters : graphFiltersOf({})
  const list = Array.isArray(nodes) ? nodes : []
  const rowMap = rows instanceof Map ? rows : new Map()
  const keep = []
  const dropped = { level: 0, missing: 0, project: 0, status: 0, days: 0 }

  for (const node of list) {
    const level = String(node?.level ?? '')
    const id = uidOf(node?.id)
    if (f.level.length > 0 && !f.level.includes(level)) {
      dropped.level += 1
      continue
    }
    const row = rowMap.get(`${level}\0${id}`)
    if (row === undefined || row === null) {
      // 本地库没有这一行：可能是别的工作区、已归档，或星图与本地库不同步。
      // 这不是「它属于本项目」，不能放行。
      dropped.missing += 1
      continue
    }
    if (f.project.length > 0 && !projectCoversAny(row.project, f.project)) {
      dropped.project += 1
      continue
    }
    if (f.status.length > 0) {
      const status = String(row.status ?? 'active').toLowerCase()
      if (!f.status.some((one) => one.toLowerCase() === status)) {
        dropped.status += 1
        continue
      }
    }
    if (f.days > 0) {
      const at = Number(row.created_at)
      if (!Number.isFinite(at) || at <= 0 || now - at > f.days * 864e5) {
        dropped.days += 1
        continue
      }
    }
    keep.push(node)
  }

  return { nodes: keep, dropped, total: list.length }
}

/** 过滤结果的短说明；没有过滤条件时返回空串。 */
export function graphFilterNote(filters, filtered) {
  if (!filters?.active) return ''
  const total = Number(filtered?.total ?? 0)
  const kept = Array.isArray(filtered?.nodes) ? filtered.nodes.length : 0
  const dropped = filtered?.dropped ?? {}
  const detail = [
    ['missing', '本地库查不到'],
    ['project', '属别的项目'],
    ['level', '层不符'],
    ['status', '状态不符'],
    ['days', '超出天数'],
  ]
    .map(([key, text]) => (Number(dropped[key] ?? 0) > 0 ? `${text} ${Number(dropped[key])} 条` : ''))
    .filter((one) => one !== '')
    .join('、')

  if (kept === 0) {
    return (
      `星图节点按 ${filters.label} 过滤后一条都没留下（原有 ${total} 条` +
      `${detail === '' ? '' : `；${detail}`}）。这不是「星图里没有相关记忆」，` +
      '是这一刀之后没有能并进来的节点。'
    )
  }
  return (
    `星图节点已按 ${filters.label} 过滤：保留 ${kept} / ${total} 条` +
    `${detail === '' ? '' : `（${detail}）`}——星图独有的条目也走同一套条件，不会把别的项目带回来。`
  )
}
