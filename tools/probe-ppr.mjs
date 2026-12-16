/**
 * 探针：PPR 多路径关联扩散（P443，未发版；借鉴 spatial-memory-engine 的个性化 PageRank）
 *
 * 钉住五件事：
 *  1. 默认不传 ppr 时逐字节不变（无 ppr 字段、ppr:false / 非布尔值也不激活）
 *  2. 开启后多路径节点反超单路径节点，并捞回旧口径被门槛漏掉的候选
 *  3. 新增名额有上限：ppr-only 只能占保留位，limit=1 时一个都不塞
 *  4. 同一套约束照旧生效：dynamicHops 软边拦截、crossWorkspace:false、节点上限 500
 *  5. 工具层默认打开、NEBULA_PPR=0 可回滚（schema 没加参数，不加字面量）
 */
import { root } from './_root.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const NEB = join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'host')
const { recall } = await import(pathToFileURL(join(NEB, 'recall.js')).href)

let pass = 0
let fail = 0
const bad = []
function ok(name, cond, detail) {
  if (cond) {
    pass++
    console.log('PASS ' + name)
  } else {
    fail++
    bad.push(`${name}${detail ? '  —— ' + detail : ''}`)
  }
}

const mk = (id, title, content, ws = 'w1') => ({
  i: -1, id, uid: id, label: title, title, content, project: 'p', keywords: [], level: 'fact',
  ws, wsTitle: ws, importance: 3, status: 'active',
})
const fixIdx = (g) => {
  g.nodes.forEach((n, i) => { n.i = i })
  return g
}
const nodes = [
  mk('s1', 'alpha beta 中心一', 'alpha beta seed one'),
  mk('s2', 'alpha beta 中心二', 'alpha beta seed two'),
  mk('s3', 'alpha beta 中心三', 'alpha beta seed three'),
  mk('s4', 'alpha beta 中心四', 'alpha beta seed four'),
  mk('a', '强单路目标', 'gamma delta unrelated'),
  mk('b', '弱多路目标', 'epsilon unrelated'),
  mk('c', '弱两路候选', 'zeta unrelated'),
]
const edges = [
  { s: 0, t: 4, w: 0.9, type: 'semantic' },
  { s: 0, t: 5, w: 0.35, type: 'semantic' },
  { s: 1, t: 5, w: 0.35, type: 'semantic' },
  { s: 2, t: 5, w: 0.35, type: 'semantic' },
  { s: 3, t: 5, w: 0.35, type: 'semantic' },
  { s: 0, t: 6, w: 0.05, type: 'semantic' },
  { s: 1, t: 6, w: 0.05, type: 'semantic' },
  { s: 2, t: 6, w: 0.05, type: 'semantic' },
  { s: 3, t: 6, w: 0.05, type: 'semantic' },
]
const graph = fixIdx({ nodes, edges })
const idsOf = (r) => r.hits.map((h) => h.id)
const byId = (r, id) => r.hits.find((h) => h.id === id)

const off = recall(graph, 'alpha beta', { limit: 10, hops: 2 })
const offFalse = recall(graph, 'alpha beta', { limit: 10, hops: 2, ppr: false })
const on = recall(graph, 'alpha beta', { limit: 10, hops: 2, ppr: true })

ok('P1 默认无 ppr 字段（旧调用者回执原样）', off.ppr === undefined, JSON.stringify(off.ppr))
ok('P2 默认与 ppr:false 回执逐字节一致（含命中顺序与分数）',
  JSON.stringify(off.hits) === JSON.stringify(offFalse.hits) && offFalse.ppr === undefined)
const offString = recall(graph, 'alpha beta', { limit: 10, hops: 2, ppr: 'yes' })
const offNum = recall(graph, 'alpha beta', { limit: 10, hops: 2, ppr: 1 })
ok('P3 只有布尔 true 激活（字符串 / 数字无效）',
  offString.ppr === undefined && offNum.ppr === undefined && JSON.stringify(offString.hits) === JSON.stringify(off.hits))

ok('P4 开启 PPR 回执带参数账（damping/iterations/nodes/edges）',
  on.ppr && on.ppr.damping === 0.85 && on.ppr.iterations >= 1 && on.ppr.iterations <= 20 &&
  on.ppr.nodes === 7 && on.ppr.edges > 0, JSON.stringify(on.ppr))

const offRankB = idsOf(off).indexOf('b')
const offRankA = idsOf(off).indexOf('a')
const onRankB = idsOf(on).indexOf('b')
const onRankA = idsOf(on).indexOf('a')
ok('P5 关闭时单路 a 在 b 前面、b 已凭旧口径挤进榜内', offRankA >= 0 && offRankB > offRankA,
  `off a=${offRankA} b=${offRankB}`)
ok('P6 开启后多路 b 反超单路 a', onRankB >= 0 && onRankB < onRankA, `on a=${onRankA} b=${onRankB}`)
ok('P7 多路径加成真的抬高 b 的分数与 spread',
  byId(on, 'b').score > byId(off, 'b').score && byId(on, 'b').spread > byId(off, 'b').spread,
  `off b=${byId(off, 'b').score}/${byId(off, 'b').spread} on b=${byId(on, 'b').score}/${byId(on, 'b').spread}`)
ok('P8 旧口径漏掉的 c 被 PPR 捞回，b、c 的 why 都写明 PPR（即使 b 有旧单路）',
  byId(off, 'c') === undefined && byId(on, 'c') && byId(on, 'c').direct === 0 &&
  String(byId(on, 'c').why).includes('PPR') && String(byId(on, 'b').why).includes('PPR'),
  `off c=${Boolean(byId(off, 'c'))} on c=${JSON.stringify(byId(on, 'c'))} on b.why=${byId(on, 'b')?.why}`)
ok('P9 PPR 捞回的条目分数/扩散值按有效支撑显示', byId(on, 'c').score > 0 && byId(on, 'c').spread > 0,
  `c score=${byId(on, 'c')?.score} spread=${byId(on, 'c')?.spread}`)

const onL1 = recall(graph, 'alpha beta', { limit: 1, hops: 2, ppr: true })
ok('P10 limit=1 时不留保留位（PPR-only 一个都不塞）',
  onL1.hits.length === 1 && !idsOf(onL1).includes('c') && onL1.hits[0].id === off.hits[0].id,
  idsOf(onL1).join(','))
const onL5 = recall(graph, 'alpha beta', { limit: 5, hops: 2, ppr: true })
ok('P11 limit=5 时保留位恰好给一条 PPR-only', idsOf(onL5).includes('c') && onL5.hits.length === 5,
  idsOf(onL5).join(','))

// —— 同一套约束照旧生效 ——
const gDyn = fixIdx({
  nodes: [mk('s', 'alpha beta', 'alpha beta seed'), mk('m', 'unrelated mid', 'qqq www'), mk('t', 'unrelated tail', 'zzz xxx')],
  edges: [
    { s: 0, t: 1, w: 0.9, type: 'semantic' },
    { s: 1, t: 2, w: 0.9, type: 'semantic' },
  ],
})
const dynOn = recall(gDyn, 'alpha beta', { limit: 10, hops: 2, ppr: true })
const dynOff = recall(gDyn, 'alpha beta', { limit: 10, hops: 2, ppr: true, dynamicHops: false })
ok('P12 dynamicHops 默认拦第二跳软边：PPR 图也不伸到 tail',
  !idsOf(dynOn).includes('t') && dynOn.ppr.nodes < dynOff.ppr.nodes,
  `dyn ppr=${JSON.stringify(dynOn.ppr)} hits=${idsOf(dynOn).join(',')}`)
ok('P13 dynamicHops:false 时 tail 可达（阴性对照）',
  dynOff.ppr.nodes === 3 && idsOf(dynOff).includes('t'),
  `dynOff ppr=${JSON.stringify(dynOff.ppr)} hits=${idsOf(dynOff).join(',')}`)

const gCross = fixIdx({
  nodes: [mk('s', 'alpha beta', 'alpha beta seed', 'w1'), mk('x', 'other', 'unrelated', 'w2')],
  edges: [{ s: 0, t: 1, w: 0.9, type: 'semantic' }],
})
const crossOn = recall(gCross, 'alpha beta', { limit: 10, hops: 2, ppr: true })
const crossOff = recall(gCross, 'alpha beta', { limit: 10, hops: 2, ppr: true, crossWorkspace: false })
ok('P14 crossWorkspace:false 时 PPR 不跨工作区',
  idsOf(crossOn).includes('x') && crossOn.ppr.nodes === 2 &&
  !idsOf(crossOff).includes('x') && crossOff.ppr.nodes === 1,
  `on=${idsOf(crossOn).join(',')}/${crossOn.ppr.nodes} off=${idsOf(crossOff).join(',')}/${crossOff.ppr.nodes}`)

// —— 节点上限 500 ——
const huge = []
for (let i = 0; i < 550; i++) huge.push(mk('h' + i, 'h' + i, 'nothing'))
const gHuge = fixIdx({ nodes: huge, edges: [] })
const hugeOn = recall(gHuge, 'no-such-term', { limit: 3, seedIds: huge.map((x) => x.id), ppr: true })
ok('P15 活跃子图截在 500 节点（PPR_NODE_CAP）', hugeOn.ppr.nodes === 500 && hugeOn.hits.length === 3,
  `ppr.nodes=${hugeOn.ppr.nodes} hits=${hugeOn.hits.length}`)

// —— 工具层开关（源码级，不增 schema/字面量） ——
const idx = readFileSync(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'index.js'), 'utf8')
ok('P16 工具层默认开 PPR、NEBULA_PPR=0 可回滚',
  /process\.env\.NEBULA_PPR/.test(idx) && /const pprOn\s*=/.test(idx) && /ppr:\s*pprOn/.test(idx))

// —— private 过滤：隐藏节点不能当多路径的桥 ——
const gHid = fixIdx({
  nodes: [
    mk('s1', 'alpha beta 一', 'alpha beta'),
    mk('s2', 'alpha beta 二', 'alpha beta'),
    mk('s3', 'alpha beta 三', 'alpha beta'),
    mk('s4', 'alpha beta 四', 'alpha beta'),
    mk('h', '别人的私事', 'secret bridge'),
    mk('b', '经私事才够到的可见条', 'visible target'),
  ],
  edges: [
    ...([0, 1, 2, 3].map((s) => ({ s, t: 4, w: 1, type: 'explicit' }))),
    { s: 4, t: 5, w: 1, type: 'explicit' },
  ],
})
const hideH = (id) => id === 'h'
const hidNo = recall(gHid, 'alpha beta', { limit: 10, hops: 2, ppr: true })
const hidOn = recall(gHid, 'alpha beta', { limit: 10, hops: 2, ppr: true, isHidden: hideH })
const hidOff = recall(gHid, 'alpha beta', { limit: 10, hops: 2, ppr: false, isHidden: hideH })
ok('P17 isHidden 时隐藏节点不进 PPR 子图，也不经它扩散给可见条',
  idsOf(hidNo).includes('b') && hidNo.ppr.nodes === 6 &&
  hidOn.ppr.nodes === 4 && hidOn.ppr.edges === 0 && !idsOf(hidOn).includes('b') && !idsOf(hidOn).includes('h'),
  `no=${idsOf(hidNo).join(',')}/${hidNo.ppr?.nodes} on=${idsOf(hidOn).join(',')}/nodes=${hidOn.ppr?.nodes}/edges=${hidOn.ppr?.edges}`)
ok('P18 关闭 PPR 时 isHidden 同样阻断旧扩散（阴性对照：不隐藏则可达）',
  idsOf(recall(gHid, 'alpha beta', { limit: 10, hops: 2 })).includes('b') &&
  !idsOf(hidOff).includes('b') && !idsOf(hidOff).includes('h'),
  `plain=${idsOf(recall(gHid, 'alpha beta', { limit: 10, hops: 2 })).join(',')} hiddenOff=${idsOf(hidOff).join(',')}`)
ok('P19 工具层把 exec.visibility.hidden 传进 recall（源码接线）',
  /isHidden:\s*hidden\s*\?/.test(idx) && /isHiddenId\(hidden, id\)/.test(idx))

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) { for (const b of bad) console.log('FAIL ' + b); process.exit(1) }
