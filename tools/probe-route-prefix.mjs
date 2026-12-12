// 路由前缀围栏（2026-12-13）：http.js 以前直接 `url.pathname.slice(PREFIX.length)`，
// 任意长度 ≥ 前缀的路径都会被切片命中路由（/xxxxxxxxxxxxxxxxxxx/graph → /graph），
// 前缀白名单形同虚设。修法：routeOf() 只认 PREFIX 本身与 PREFIX + '/' 开头，其余返回 null。
// 本探针先红后绿：routeOf 不存在或旧语义回流都会红。
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const httpMod = await import(pathToFileURL(join(root, 'vendor', 'dsh-memory-nebula', 'lib', 'host', 'http.js')).href)
const { PREFIX, routeOf } = httpMod

let pass = 0
let total = 0
function eq(name, got, want) {
  total += 1
  if (got === want) {
    pass += 1
    console.log(`PASS  ${name}  ${JSON.stringify(got)}`)
  } else {
    console.log(`FAIL  ${name}  期望 ${JSON.stringify(want)}，实际 ${JSON.stringify(got)}`)
  }
}

eq('前缀本身 → 根路由', routeOf(PREFIX), '/')
eq('前缀 + /graph', routeOf(`${PREFIX}/graph`), '/graph')
eq('前缀 + 尾斜杠 → 根路由', routeOf(`${PREFIX}/`), '/')
eq('19 个字符的假前缀不能命中', routeOf('/aaaaaaaaaaaaaaaaaaa/graph'), null)
eq('前缀后多一位的路径不能命中', routeOf(`${PREFIX}X/graph`), null)
eq('完全不相干的路径不能命中', routeOf('/graph'), null)

console.log(`\n${pass} PASS / ${total - pass} FAIL  probe-route-prefix`)
if (pass < total) process.exit(1)
console.log(`ALL PASS  probe-route-prefix：${pass}/${total}`)
