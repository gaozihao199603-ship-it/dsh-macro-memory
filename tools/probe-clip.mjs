/**
 * [0.65.0] 截断口径的统一探针。
 *
 * 钉的是「按码点切，不按 UTF-16 码元切」：
 *   ① clipText / cutHead / cutTail 在 emoji、生僻字边界上不留孤立代理；
 *   ② 短于等于上限时原样返回，不添省略号，也不改变内容；
 *   ③ 全仓不再有旧的 slice(0, …) 截断写法（静态形状）；
 *   ④ charCount 数的是字符数，不是码元数。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

let pass = 0
let fail = 0
const failures = []
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1
    console.log(`PASS ${name}${detail === '' ? '' : `  ${detail}`}`)
  } else {
    fail += 1
    failures.push(name)
    console.log(`FAIL ${name}${detail === '' ? '' : `  ${detail}`}`)
  }
}

const loneHigh = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/
const loneLow = /(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/
const clean = (s) => !loneHigh.test(s) && !loneLow.test(s)

const { clipText, cutHead, cutTail, charCount } = await import(pathToFileURL(join(root, 'lib', 'macro', 'clip.js')).href)

// ── C1 clipText：切点落在 emoji 中间 ────────────────────────────────
{
  const text = `${'A'.repeat(46)}😀掉在边界上`
  const out = clipText(text, 48)
  check('C1a 切点落在 emoji 中间时没有孤立代理', clean(out), JSON.stringify(out.slice(-4)))
  check('C1b 真的截断了（末尾是省略号、码点数不超过上限）', out.endsWith('…') && charCount(out) <= 48, out)
  check('C1c 短文本原样返回', clipText('短句', 48) === '短句')
  check('C1d 上限为 0 / 非法值时返回空串', clipText('abc', 0) === '' && clipText('abc', Number.NaN) === '')
}

// ── C2 cutHead / cutTail：不加省略号，正好 max 个码点 ────────────────
{
  const text = `${'B'.repeat(3)}😀${'C'.repeat(3)}`
  const head = cutHead(text, 4)
  check('C2a cutHead 取满 4 个码点且不留半个 emoji', charCount(head) === 4 && clean(head), head)
  const tail = cutTail(text, 4)
  check('C2b cutTail 从尾部取满 4 个码点且不留半个 emoji', charCount(tail) === 4 && clean(tail), tail)
  check('C2c 不超过上限时返回原串', cutHead('😀😀', 5) === '😀😀' && cutTail('😀😀', 2) === '😀😀')
}

// ── C3 charCount 数码点 ────────────────────────────────────────────
{
  check('C3a charCount 把 emoji 算作 1 个字符', charCount('😀😀a') === 3, String(charCount('😀😀a')))
  check('C3b charCount 对空值给 0', charCount(null) === 0 && charCount(undefined) === 0)
}

// ── C4 静态形状：旧的码元截断不许回来 ───────────────────────────────
{
  const scans = [
    ['lib/macro/chain.js', /\.slice\(0, HEAD_MAX\)/],
    ['lib/macro/tree.js', /\.slice\(0, HEAD_MAX\)/],
    ['lib/macro/defs/project.js', /\.slice\(0, ROW_HEAD - 1\)/],
    ['lib/macro/defs/search.js', /\.slice\(0, MQ_ROW_CHARS\)/],
    ['lib/macro/topicpages.js', /\.slice\(0, TOPIC_TITLE_MAX - 1\)/],
    ['lib/macro/dreamledger.js', /raw\.slice\(0, CAP\)/],
    ['lib/macro/prompt.js', /t\.slice\(0, budget\)/],
  ]
  const bad = scans.filter(([file, re]) => re.test(readFileSync(join(root, file), 'utf8'))).map(([f]) => f)
  check('C4a 旧的码元截断写法已经清干净', bad.length === 0, bad.join('、'))

  const uses = [
    'lib/macro/chain.js',
    'lib/macro/fusion.js',
    'lib/macro/panel.js',
    'lib/macro/neighbor.js',
    'lib/macro/projects.js',
    'lib/macro/projectprofile.js',
    'lib/macro/defs/project.js',
    'lib/macro/defs/read.js',
    'lib/macro/defs/search.js',
    'lib/macro/tree.js',
    'lib/macro/topicpages.js',
    'lib/macro/why.js',
    'lib/macro/defs/audit.js',
  ]
  const lack = uses.filter((f) => !readFileSync(join(root, f), 'utf8').includes('clipText('))
  check('C4b 各调用点都走 clipText', lack.length === 0, lack.join('、'))

  // 递归扫一遍：lib/macro 下不允许出现 `${x.slice(0, N)}…` 这种模板截断
  const hits = []
  const walk = (dir) => {
    for (const one of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, one.name)
      if (one.isDirectory()) { walk(abs); continue }
      if (!one.name.endsWith('.js') || one.name === 'clip.js') continue
      const src = readFileSync(abs, 'utf8')
      const re = /\.slice\(0, [A-Z][A-Z0-9_]*(?: - 1)?\)\}/g
      if (re.test(src)) hits.push(abs.slice(root.length + 1))
    }
  }
  walk(join(root, 'lib', 'macro'))
  check('C4c 模板字符串里的码元截断也清干净了', hits.length === 0, hits.join('、'))
}

// ── C5 「N 字」的口径：说字就数码点，别拿码元冒充 ─────────────────
{
  const { rewriteGuard } = await import(pathToFileURL(join(root, 'lib', 'macro', 'revisions.js')).href)
  const short = rewriteGuard('😀'.repeat(100), '换了', { level: 'lesson' })
  check('C5a 100 个 emoji 的 lesson 只有 100 字，不到 120 字闸', short.ok === true, JSON.stringify(short))
  const long = rewriteGuard('😀'.repeat(130), '换了', { level: 'lesson' })
  check('C5b 130 个 emoji 就是 130 字，过闸并报 130 字（不是 260）', long.ok === false && /有 130 字/.test(long.why), long.why ?? '')

  const scans = [
    ['lib/macro/defs/read.js', /\${said\.length} 字/],
    ['lib/macro/defs/project.js', /\${full\.length} 字/],
    ['lib/macro/revisions.js', /\${b\.length} 字/],
  ]
  const bad = scans.filter(([f, re]) => re.test(readFileSync(join(root, f), 'utf8'))).map(([f]) => f)
  check('C5c 「N 字」的旧写法（.length）已经清干净', bad.length === 0, bad.join('、'))
  const uses = ['lib/macro/defs/read.js', 'lib/macro/defs/project.js', 'lib/macro/revisions.js']
  const lack = uses.filter((f) => !readFileSync(join(root, f), 'utf8').includes('charCount('))
  check('C5d 三处报字数都走 charCount', lack.length === 0, lack.join('、'))
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail > 0) {
  console.log(`失败：${failures.join('、')}`)
  process.exit(1)
}
