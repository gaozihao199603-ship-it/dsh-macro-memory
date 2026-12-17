// 星图出口把别人的 private 命中滤掉之后，正文要承认「有东西没给你看」。
// 判据直接钉隐私层的纯函数与渲染层，不启引擎、不读库。
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const { filterRecallResult, filterBridgeResult, isHiddenId } = await import(
  pathToFileURL(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'host', 'privacy.js')).href
)
const { formatHits } = await import(
  pathToFileURL(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'index.js')).href
)
const { bridge: rawBridge } = await import(
  pathToFileURL(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'host', 'bridge.js')).href
)
const { buildGraph } = await import(
  pathToFileURL(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'host', 'graph.js')).href
)
const { Nebula } = await import(
  pathToFileURL(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'host', 'nebula.js')).href
)
const { recall: rawRecall } = await import(
  pathToFileURL(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'host', 'recall.js')).href
)

let passed = 0
const failures = []
const ok = (cond, name, extra = '') => {
  if (cond) {
    passed += 1
    console.log(`PASS ${name}`)
  } else {
    failures.push(`${name} ${extra}`)
    console.log(`FAIL ${name} ${extra}`)
  }
}

const hidden = new Set(['0msecret'])
const secret = { id: '0msecret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', level: 'fact', ws: 'w', score: 9, label: '保险柜口令在花盆底下' }
const visible = { id: '0mopen-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', level: 'fact', ws: 'w', score: 8, label: '门口那盏灯换成声控的了' }

// H1 滤掉要计数，可见的照旧
const r1 = filterRecallResult({ hits: [secret, visible], seeds: [], nodes: 10, scanned: 2, query: '口令' }, hidden)
ok(r1.hits.length === 1 && r1.hits[0].id === visible.id, 'H1 命中里只剩可见那条', `got=${r1.hits.length}`)
ok(r1.hiddenHits === 1, 'H1b 滤掉几条要有数', `hiddenHits=${r1.hiddenHits}`)

// H2 全滤空：不许再说「一条都对不上」
const r2 = filterRecallResult({ hits: [secret], seeds: [], nodes: 10, scanned: 1, query: '口令', unknown: ['口令'] }, hidden)
const t2 = formatHits(r2, '')
ok(!t2.includes('一条都对不上'), 'H2 不许把 private 命中读成图里没有', t2.slice(0, 120))
ok(t2.includes('不在你的可见范围'), 'H2b 要说清有几条没给你看', t2.slice(0, 120))
ok(t2.includes('在你可见的节点里没出现'), 'H2c 未知词不许断言从没出现过', t2.slice(0, 160))

// H3 有可见命中时也要报一句
const t3 = formatHits(r1, '')
ok(t3.includes('另有 1 条命中不在你的可见范围里'), 'H3 少掉的条数要写在抬头', t3.split('\n')[0])
ok(t3.includes('声控'), 'H3b 可见那条照旧列出')

// H4 没有 hidden 时不该多话（正对照）
const plain = filterRecallResult({ hits: [], seeds: [], nodes: 10, scanned: 3, query: '口令' }, null)
const t4 = formatHits(plain, '')
ok(t4.includes('一条都对不上') && !t4.includes('可见范围'), 'H4 真没有的时候照旧直说', t4.slice(0, 120))

// H5 同题副本里的隐藏也摘掉并计数
const withAlso = { id: '0mopen-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', also: [secret.id, '0mother-cccccccccccccccccccccccccccccccc'], alsoCount: 2 }
const r5 = filterRecallResult({ hits: [withAlso], seeds: [], nodes: 10, scanned: 1, query: '灯' }, hidden)
ok(r5.hits[0].also.length === 1 && r5.hits[0].alsoCount === 1 && r5.hiddenAlso === 1, 'H5 同题副本的隐藏也摘掉', `also=${r5.hits[0].also.length} count=${r5.hits[0].alsoCount} hiddenAlso=${r5.hiddenAlso}`)
ok(isHiddenId(hidden, secret.id) && !isHiddenId(hidden, visible.id), 'H5b 前缀口径没变')

// H6 可见命中的来源链经过 private：why 与 chain 都不能带出 private 的标题或短 id
const viaSecret = {
  id: '0mopen-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  level: 'fact',
  ws: 'w',
  score: 8,
  label: '门口那盏灯换成声控的了',
  why: '经由「保险柜口令在花盆底下」(0msecret)的semantic关联扩散而来',
  chain: [{
    fromId: 'meow:w:fact:0msecret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    fromLabel: '保险柜口令在花盆底下',
    type: 'semantic',
    weight: 0.8,
  }],
}
const r6 = filterRecallResult({ hits: [viaSecret], seeds: [], nodes: 10, scanned: 1, query: '灯' }, hidden)
const t6 = formatHits(r6, '')
ok(
  !t6.includes('花盆') && !t6.includes('0msecret') && !JSON.stringify(r6).includes('花盆') && !JSON.stringify(r6).includes('0msecret'),
  'H6 经由 private 来源的可见命中不带出 private 标题或短 id',
  t6.slice(0, 160),
)
ok(
  r6.hits.length === 1 && r6.hits[0].why === '关联扩散' && Array.isArray(r6.hits[0].chain) && r6.hits[0].chain.length === 0,
  'H6b 可见命中保留，但私有来源的 why 退回通用说法、chain 摘掉',
  JSON.stringify(r6.hits[0]),
)

// H7 可见来源的 why 与 chain 原样保留（阴性对照）
const viaOpen = {
  id: '0mopen-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  level: 'fact',
  ws: 'w',
  score: 8,
  label: '门口那盏灯换成声控的了',
  why: '经由「门廊那盏旧灯」(0mopen)的semantic关联扩散而来',
  chain: [{
    fromId: 'meow:w:fact:0mopen-cccccccccccccccccccccccccccccccc',
    fromLabel: '门廊那盏旧灯',
    type: 'semantic',
    weight: 0.8,
  }],
}
const r7 = filterRecallResult({ hits: [viaOpen], seeds: [], nodes: 10, scanned: 1, query: '灯' }, hidden)
ok(
  r7.hits[0]?.why === viaOpen.why && r7.hits[0]?.chain?.length === 1 && r7.hits[0].chain[0].fromLabel === '门廊那盏旧灯',
  'H7 可见来源的 why/chain 不误删',
  JSON.stringify(r7.hits[0]),
)

// P524 真实归属账存的是完整 id，调用方却可能只给短 id；隐藏判断必须两个方向都认。
const fullHidden = new Set([secret.id])
ok(isHiddenId(fullHidden, '0msecret'), 'P524a 完整隐藏 id 也挡住短 id 查询')
ok(isHiddenId(fullHidden, 'meow:w:fact:0msecret'), 'P524b 完整隐藏 id 也挡住带命名空间的短节点 id')
ok(!isHiddenId(fullHidden, '0mopen') && !isHiddenId(fullHidden, 'zzzzzzzz') && !isHiddenId(fullHidden, visible.id), 'P524c 不相干的短 id 与可见节点不误伤')
const viaShortWhy = {
  id: visible.id,
  level: 'fact',
  ws: 'w',
  score: 8,
  label: '门口那盏灯换成声控的了',
  why: '经由「保险柜口令在花盆底下」(0msecret)的semantic关联扩散而来',
}
const r524 = filterRecallResult({ hits: [viaShortWhy], seeds: [], nodes: 10, scanned: 1, query: '灯' }, fullHidden)
ok(
  r524.hits[0]?.why === '关联扩散' && !JSON.stringify(r524).includes('花盆') && !JSON.stringify(r524).includes('0msecret'),
  'P524d 完整隐藏 id 配缺失 chain 时 why 里的短 id 与私有标题也要清掉',
  JSON.stringify(r524.hits?.[0]),
)

// P525 桥接必须在扩散前就去掉 private：只删最终条目，仍会借可见邻居的关联证据与候选计数泄密。
const p525Node = (id, title, content, keywords) => ({
  id, uid: id, ws: 'w', wsTitle: '工作区', level: 'fact', title, label: title, content, project: 'p',
  importance: 2, createdAt: 1, updatedAt: 1, keywords,
})
const p525Graph = buildGraph({
  now: 1,
  nodes: [
    p525Node(secret.id, '保险柜口令在花盆底下', '绝密暗语只有我知道', ['花盆']),
    p525Node(visible.id, '门口那盏灯换成声控的了', '门口灯现在声控', ['门口']),
  ],
})
p525Graph.edges = [{ s: 0, t: 1, w: 0.9, type: 'semantic', why: ['策展：保险柜暗号藏在旧账本'] }]
const p525Hide = (id) => isHiddenId(hidden, id)
const p525Query = rawBridge(p525Graph, { query: '绝密暗语', isHidden: p525Hide })
ok(
  p525Query.items.length === 0 && p525Query.seeds.length === 0 && p525Query.stats.considered === 0 &&
    !JSON.stringify(p525Query).includes('旧账本') && !JSON.stringify(p525Query).includes('保险柜'),
  'P525a private 命中不能当查询种子，也不能借可见邻居的 why 带出策展内容',
  JSON.stringify({ items: p525Query.items.length, seeds: p525Query.seeds.length, text: p525Query.text }),
)
const p525Host = Nebula.prototype.bridge.call(
  { graph: p525Graph },
  { ids: [visible.id], isHidden: p525Hide },
)
const p525Seed = filterBridgeResult(p525Host, hidden)
ok(
  p525Seed.items.length === 0 && p525Seed.seeds.length === 1 && p525Seed.seeds[0].id === visible.id &&
    p525Seed.stats.considered === 0 && !JSON.stringify(p525Seed).includes('保险柜') && !p525Seed.text.includes('旧账本'),
  'P525b 从可见条目出发也不能统计或挑中 private 邻居，可见种子仍保留',
  JSON.stringify({ items: p525Seed.items.length, stats: p525Seed.stats, text: p525Seed.text }),
)
const p525Open = rawBridge(p525Graph, { query: '绝密暗语', isHidden: () => false })
ok(
  p525Open.items.length === 1 && p525Open.seeds.length === 1 &&
    p525Open.text.includes('旧账本') && p525Open.stats.considered === 1,
  'P525c 不隐藏时原扩散结果与关联证据保持',
  JSON.stringify({ items: p525Open.items.length, seeds: p525Open.seeds.length, stats: p525Open.stats }),
)

// P535 同题折叠发生在隐私过滤之前：private 命中若当上折叠宿主，会把同标题的可见记忆一起卷走，随后整条被删。
const p535Hidden = new Set([secret.id])
const p535Hide = (id) => isHiddenId(p535Hidden, id)
const p535Title = '季度发布窗口安排表'
const p535Private = {
  id: secret.id, uid: secret.id, ws: 'w', wsTitle: '工作区', level: 'fact', title: p535Title, label: p535Title,
  content: `${p535Title} 发布窗口 ${'发布窗口 '.repeat(6)}`, project: 'p', importance: 2, createdAt: 1, updatedAt: 1,
  keywords: Array(8).fill('发布窗口'),
}
const p535Visible = {
  id: visible.id, uid: visible.id, ws: 'w', wsTitle: '工作区', level: 'fact', title: p535Title, label: p535Title,
  content: `${p535Title} 发布窗口`, project: 'p', importance: 2, createdAt: 1, updatedAt: 1, keywords: ['发布窗口'],
}
const p535Recall = (nodes) => rawRecall(buildGraph({ now: 1, nodes }), '发布窗口', {
  limit: 10, hops: 0, entityLayer: false, ppr: false, dynamicHops: false, isHidden: p535Hide,
})
const p535PrivateFirst = p535Recall([p535Private, p535Visible])
const p535FirstFiltered = filterRecallResult(p535PrivateFirst, p535Hidden)
const p535FirstText = formatHits(p535FirstFiltered, '')
ok(
  p535FirstFiltered.hits.some((h) => h.id === visible.id) && p535FirstText.includes(p535Title) &&
    p535FirstFiltered.hiddenHits === 1 && p535FirstFiltered.folded === 0 && !p535FirstText.includes('同题的另外'),
  'P535a private 排前时不吞掉同标题的可见命中，也不把它算成折叠副本',
  JSON.stringify({ raw: p535PrivateFirst.hits.map((h) => ({ id: h.id.slice(0, 10), also: h.also })), visible: p535FirstFiltered.hits.map((h) => h.id.slice(0, 10)), hiddenHits: p535FirstFiltered.hiddenHits, folded: p535FirstFiltered.folded }),
)
const p535VisibleFirst = p535Recall([p535Visible, p535Private])
const p535SecondFiltered = filterRecallResult(p535VisibleFirst, p535Hidden)
const p535SecondText = formatHits(p535SecondFiltered, '')
ok(
  p535SecondFiltered.hits.length === 1 && p535SecondFiltered.hits[0].id === visible.id && p535SecondFiltered.hiddenHits === 1 &&
    p535SecondFiltered.folded === 0 && p535SecondFiltered.hits[0].alsoCount === undefined && !p535SecondText.includes('同题的另外'),
  'P535b private 排后时可见命中照常保留，折叠数与同题计数不把私有副本算给用户',
  JSON.stringify({ raw: p535VisibleFirst.hits.map((h) => ({ id: h.id.slice(0, 10), also: h.also })), visible: p535SecondFiltered.hits.map((h) => h.id.slice(0, 10)), hiddenHits: p535SecondFiltered.hiddenHits, folded: p535SecondFiltered.folded }),
)
const p535OpenTwin = { ...p535Visible, id: '0mother-cccccccccccccccccccccccccccccccc', content: `${p535Title} 发布窗口 发布窗口` }
const p535Open = filterRecallResult(p535Recall([p535Visible, p535OpenTwin]), p535Hidden)
ok(
  p535Open.hits.length === 1 && p535Open.hits[0].also?.length === 1 && p535Open.hits[0].alsoCount === 1 &&
    p535Open.folded === 1 && p535Open.hiddenHits === 0 && formatHits(p535Open, '').includes('同题的另外 1 条已折进首条'),
  'P535c 阳性对照：两条都可见时同题折叠、计数与 also 照常',
  JSON.stringify({ hits: p535Open.hits.map((h) => ({ also: h.also, alsoCount: h.alsoCount })), folded: p535Open.folded, hiddenHits: p535Open.hiddenHits }),
)
const p535OnlyPrivate = filterRecallResult(p535Recall([p535Private]), p535Hidden)
ok(
  p535OnlyPrivate.hits.length === 0 && p535OnlyPrivate.hiddenHits === 1 &&
    formatHits(p535OnlyPrivate, '').includes('不在你的可见范围里'),
  'P535d 只有 private 命中时仍诚实说有几条被隐藏，不说成图里没有',
  JSON.stringify({ hits: p535OnlyPrivate.hits.length, hiddenHits: p535OnlyPrivate.hiddenHits }),
)

console.log(failures.length === 0 ? `ALL PASS — ${passed} passed` : `FAILURES: ${failures.length}`)
process.exit(failures.length === 0 ? 0 : 1)
