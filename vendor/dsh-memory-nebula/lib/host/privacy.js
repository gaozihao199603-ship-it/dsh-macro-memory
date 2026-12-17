/**
 * 星图出口的 private 过滤 [0.46.0]
 *
 * 星图不走 meow 的 filterSearchable，也不走 memory_read 的直读守卫：它从图里
 * 取节点、自己拼文本。只要出口不过 hidden 账本，别人的 private 就会从
 * recall / bridge / inspect / path / stats / hygiene 这些侧门原样漏出去
 * （link 则是替别人改线）。
 *
 * 本模块只做纯过滤，不启动引擎、不读库，方便被判据直接钉住。
 * hidden 账本由宿主挂在 exec.visibility.hidden 上，元素是 8 位短 id；
 * 星图节点是完整的「短 id-32 位」，所以必须前缀匹配。
 */
import { renderLine } from './bridge.js'

/** 把宿主给的 hidden 账本收成一个可遍历集合；空/缺省返回 null。 */
export function hiddenOf(exec) {
  const raw = exec?.visibility?.hidden
  if (raw instanceof Set) return raw.size > 0 ? raw : null
  if (Array.isArray(raw)) return raw.length > 0 ? new Set(raw) : null
  return null
}

/**
 * 完整 id 命中，或以 hidden 里的短 id 为前缀，都算隐藏。
 *
 * [local-patch 2026-12-13 P158] 星图节点的 id 是 `meow:<工作区>:<层>:<记忆 id>`，
 * 而归属账里存的是**裸记忆 id**。旧写法只比 `text.startsWith(prefix)`——节点 id 以
 * `meow:` 开头，永远不可能以裸 id 开头，于是 private 节点在星图里从来没被挡住过
 * （同一工作区、别的工作区都一样）。这里同时比最后一个 `:` 之后那一段。
 */
export function isHiddenId(hidden, id) {
  if (!hidden) return false
  const text = String(id || '')
  if (!text) return false
  if (typeof hidden.has === 'function' && hidden.has(text)) return true
  const cut = text.lastIndexOf(':')
  const tail = cut >= 0 ? text.slice(cut + 1) : text
  // [local-patch 2026-12-17 P524] 归属账存完整 id，调用方允许给短前缀：两个方向、裸 id 与命名空间尾段四种组合都要认。
  const forms = text === tail ? [text] : [text, tail]
  for (const short of hidden) {
    const prefix = String(short || '')
    if (!prefix) continue
    const pcut = prefix.lastIndexOf(':')
    const ptail = pcut >= 0 ? prefix.slice(pcut + 1) : prefix
    const hiddenForms = prefix === ptail ? [prefix] : [prefix, ptail]
    for (const a of forms) {
      for (const b of hiddenForms) {
        if (a && b && (a.startsWith(b) || b.startsWith(a))) return true
      }
    }
  }
  return false
}

/** nebula_recall 的出口：命中、种子、同题副本一起过滤。 */
// [local-patch 2026-12-13 P140] 滤掉多少条也要记下来：全滤空时正文原来照样断言
// 「一条都对不上」，读者会把「别人的 private」读成「图里没有」。日志里不许出现 id。
export function filterRecallResult(res, hidden) {
  if (!res || !hidden) return res
  const hits = []
  let hiddenHits = 0
  let hiddenAlso = 0
  for (const hit of res.hits || []) {
    if (isHiddenId(hidden, hit?.id || hit?.uid)) {
      hiddenHits += 1
      hiddenAlso += Array.isArray(hit?.also) ? hit.also.filter((id) => isHiddenId(hidden, id)).length : 0
      continue
    }
    const chain = Array.isArray(hit?.chain)
      ? hit.chain.filter((one) => !isHiddenId(hidden, one?.fromId))
      : null
    let privateVia = chain !== null && chain.length !== hit.chain.length
    let why = hit?.why
    // [local-patch 2026-12-16 P438] why 里原本印着前一跳节点的标题与 8 位 id；
    // chain 缺失或调用方没给 chain 时，也不能靠文本里的私有短 id 漏出去。
    if (!privateVia && typeof why === 'string' && why !== '') {
      for (const short of hidden) {
        const prefix = String(short || '')
        if (!prefix) continue
        const bare = prefix.slice(prefix.lastIndexOf(':') + 1)
        // [local-patch 2026-12-17 P524] why 里只印前 8 位短 id，而账本存完整 id：拿账本的短形态与它比。
        const token = bare.length > 8 ? bare.slice(0, 8) : bare
        if (why.includes(prefix) || (token.length >= 4 && why.includes(token))) {
          privateVia = true
          break
        }
      }
    }
    if (privateVia) why = '关联扩散'
    const base = {
      ...hit,
      ...(why !== undefined ? { why } : {}),
      ...(chain !== null ? { chain } : {}),
    }
    if (!Array.isArray(hit?.also)) {
      hits.push(base)
      continue
    }
    const also = hit.also.filter((id) => !isHiddenId(hidden, id))
    const removed = hit.also.length - also.length
    hiddenAlso += removed
    const alsoCount = Math.max(0, Number(hit.alsoCount || hit.also.length) - removed)
    hits.push({ ...base, also, alsoCount })
  }
  const seeds = (res.seeds || []).filter((seed) => !isHiddenId(hidden, seed?.id || seed?.uid))
  // 实体行只有 label/type/members，没有成员 id，无法证明这组成员里没有 private；
  // 宁可这一轮不显示实体提示，也不拿「某项目有 3 条」当侧信道。
  return { ...res, hits, seeds, entities: [], hiddenHits, hiddenAlso }
}

/** nebula_bridge 的出口：条目和种子过滤后必须重排 text，不能留着旧正文。 */
export function filterBridgeResult(res, hidden) {
  if (!res || !hidden) return res
  const items = (res.items || []).filter((item) => !isHiddenId(hidden, item?.id || item?.uid))
  const seeds = (res.seeds || []).filter((seed) => !isHiddenId(hidden, seed?.id || seed?.uid))
  const text = items.map(renderLine).join('\n')
  const scoped = res.stats?.hiddenFiltered === true
  return {
    ...res,
    items,
    seeds,
    text,
    stats: {
      ...(res.stats || {}),
      seedCount: seeds.length,
      considered: scoped ? Number(res.stats.considered) || 0 : items.length,
      picked: items.length,
      chars: text.length,
    },
  }
}

/** nebula_inspect 的出口：本条隐藏就整条不给；可见条目的私有邻居也剔掉。 */
export function filterDetail(detail, hidden) {
  if (!detail || !hidden) return detail
  if (isHiddenId(hidden, detail.id)) return null
  const neighbors = (detail.neighbors || []).filter((n) => !isHiddenId(hidden, n?.id))
  return { ...detail, neighbors, degree: neighbors.length }
}

/**
 * nebula_path 的出口：链上只要有一个节点是别人的 private，整条链都不给。
 *
 * 只删那一个节点会把「A ⇢ B ⇢ C」拼成一条假边——读者会以为 A 直接连着 C。
 * 路径是证据链，证据缺一环就不能冒充「这两条没有关系」，所以单独标 privateBlocked，
 * 让调用方说「经过私事，不给看」，而不是说「没有关系」。
 */
export function filterPathResult(res, hidden) {
  if (!res || !hidden || !res.found) return res
  const nodes = Array.isArray(res.nodes) ? res.nodes : []
  if (!nodes.some((n) => isHiddenId(hidden, n?.id))) return res
  return { ...res, found: false, privateBlocked: true, nodes: [], edges: [], hops: 0, score: 0 }
}

/** nebula_stats 的出口：枢纽榜逐条过滤；全图聚合计数保留，由调用方说明口径。 */
export function filterStatsOverview(o, hidden) {
  if (!o || !hidden) return o
  const hubs = (o.hubs || []).filter((h) => !isHiddenId(hidden, h?.id))
  return { ...o, hubs }
}

/** 体检条目只要有一端是 private 就整条不列（条目本身带标题与 id）。 */
function hygieneItemHidden(item, hidden) {
  if (!item || typeof item !== 'object') return false
  if (isHiddenId(hidden, item.id) || isHiddenId(hidden, item.other)) return true
  return isHiddenId(hidden, item.a?.id) || isHiddenId(hidden, item.b?.id)
}

/** nebula_hygiene 的出口：名单逐条过滤；全图 total/counts 原样留给调用方，有 hidden 时调用方只按可见名单报数。 */
export function filterHygieneResult(h, hidden) {
  if (!h || !hidden) return h
  const items = {}
  for (const [kind, arr] of Object.entries(h.items || {})) {
    items[kind] = (Array.isArray(arr) ? arr : []).filter((it) => !hygieneItemHidden(it, hidden))
  }
  return { ...h, items }
}
