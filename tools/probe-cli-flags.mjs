/**
 * 探针：CLI 不认识的参数会不会被静默吃掉（0.53.2）
 *
 * 为什么要有这一支：`parseArgv` 以前对任何 `--xxx` 都照单全收，没人读的键就静静躺着。
 * 用户把 `--status` 打成 `--stauts`，筛选取值被当成它的值吃掉，命令照跑、输出照旧，
 * 用户只会以为「筛选没生效」或「库里没有 stale」。这不是文档问题，是**手误没有回声**。
 *
 * 五条硬口径：
 *  1) 根本不存在的长参数 → 退 2，并给最近似的写法（--stauts → --status）；
 *  2) `--k=v` 形式同样要拦（不能只拦空格形式）；
 *  3) 单横线短参数只认 -h，`-k 5` 不许被当成位置参数；
 *  4) 合法参数不许误伤：--budget / --neighbors / --no-nebula / --json 照常；
 *  5) `--` 之后的 token 是值，哪怕以 -- 开头（查 `--foo` 不许报参数错）。
 *
 * 隔离：每个用例自己 mkdtemp 一份 DSH_HOME + 工作区；跑完删目录。
 */
import { root } from './_root.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const bin = join(root, 'bin', 'macro-memory.mjs')

let pass = 0
let fail = 0
const bad = []
function ok(name, cond, detail) {
  if (cond) {
    pass++
    console.log('PASS ' + name + (detail ? '  ' + detail : ''))
  } else {
    fail++
    bad.push(name + (detail ? '  ' + detail : ''))
    console.log('FAIL ' + name + (detail ? '  ' + detail : ''))
  }
}

const made = []
function sandbox(tag = 'flags') {
  const home = mkdtempSync(join(tmpdir(), `macro-${tag}-home-`))
  const ws = mkdtempSync(join(tmpdir(), `macro-${tag}-ws-`))
  made.push(home, ws)
  return { home, ws }
}

/** 真起子进程跑 CLI；返回 {code, text}，不抛。 */
function run(ctx, argv) {
  const env = { ...process.env, DSH_HOME: ctx.home }
  try {
    const text = execFileSync(process.execPath, [bin, '--cwd', ctx.ws, ...argv], {
      encoding: 'utf8',
      env,
      timeout: 120000,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, text }
  } catch (e) {
    return { code: e.status ?? -1, text: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

/** 不注入 --cwd 的真跑：专门验缺值的全局参数会不会静默退回进程 cwd。 */
function runAt(ctx, argv) {
  const env = { ...process.env, DSH_HOME: ctx.home }
  try {
    const text = execFileSync(process.execPath, [bin, ...argv], {
      cwd: ctx.ws,
      encoding: 'utf8',
      env,
      timeout: 120000,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, text }
  } catch (e) {
    return { code: e.status ?? -1, text: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

try {
  // 1) 长参数拼错：退 2、点名、给建议，且没有真的跑 stats
  {
    const c = sandbox()
    const r = run(c, ['--stauts', 'stale', 'stats'])
    ok('F1 --stauts 退 2', r.code === 2, `code=${r.code}`)
    ok('F1b 点名原参数', r.text.includes('不认识的参数：--stauts'))
    ok('F1c 建议 --status', r.text.includes('--status'))
    ok('F1d 没有执行命令', !r.text.includes('宏记忆 · 库概况'))
  }

  // 2) --k=v 形式也要拦
  {
    const c = sandbox()
    const r = run(c, ['--projcet=甲', 'project', '*'])
    ok('F2 equals 形式退 2', r.code === 2, `code=${r.code}`)
    ok('F2b 建议 --project', r.text.includes('--project'))
  }

  // 3) 单横线短参数：只认 -h
  {
    const c = sandbox()
    const r = run(c, ['-k', '5', 'search', 'foo'])
    ok('F3 -k 退 2', r.code === 2, `code=${r.code}`)
    ok('F3b 点名 -k', r.text.includes('不认识的参数：-k'))
    ok('F3c 不打印搜索结果', !r.text.includes('这个词在库里一次都没出现过'))
  }

  // 4) 近似但有多个候选时仍给最接近的（conten-max → content-max）
  {
    const c = sandbox()
    const r = run(c, ['--conten-max', '50', 'search', 'x'])
    ok('F4 建议 --content-max', r.text.includes('--content-max'))
  }

  // 5) 完全不相干：退 2，但不硬猜
  {
    const c = sandbox()
    const r = run(c, ['--totally-unknown', 'stats'])
    ok('F5 未知参数退 2', r.code === 2, `code=${r.code}`)
    ok('F5b 不硬猜', !r.text.includes('是想写'))
    ok('F5c 指向帮助', r.text.includes('macro-memory --help'))
  }

  // 6) 合法参数不误伤
  {
    const c = sandbox()
    const r = run(c, ['search', '--budget', '200', '--k', '3', '--no-nebula', 'hello'])
    ok('F6 合法 search 参数不退 2', r.code === 0, `code=${r.code}`)
  }

  // 7) -- 之后的值不以参数论：先种一条内容就是 --foo 的记忆，再查回来
  {
    const c = sandbox()
    const seed = run(c, ['remember', '--no-nebula', '--project', '探针', '--keywords', 'foo', '--', '--foo'])
    ok('F7 种子写入成功', seed.code === 0 && seed.text.includes('记忆已写入'), `code=${seed.code}`)
    const r = run(c, ['search', '--no-nebula', '--', '--foo'])
    ok('F7b -- 转义不退 2', r.code === 0, `code=${r.code}`)
    ok('F7c 查询词就当值用（正文里查回 --foo）', r.text.includes('--foo'))
    ok('F7d 没报参数错', !r.text.includes('不认识的参数'))
  }

  // 8) help 仍然退 0，并把 --budget / --neighbors 写出来
  {
    const c = sandbox()
    const r = run(c, ['--help'])
    ok('F8 help 退 0', r.code === 0, `code=${r.code}`)
    ok('F8b 帮助含 --budget', r.text.includes('--budget'))
    ok('F8c 帮助含 --neighbors', r.text.includes('--neighbors'))
    ok('F8d 写明会拦未知参数', r.text.includes('不认识的参数会直接报错'))
  }

  // 9) 布尔开关仍不吃命令（与 stats 探针同一条底线）
  {
    const c = sandbox()
    const r = run(c, ['--no-nebula', 'stats'])
    ok('F9 --no-nebula stats 仍是 stats', r.code === 0 && r.text.includes('宏记忆 · 库概况'), `code=${r.code}`)
  }

  // 10) --version 不受影响
  {
    const c = sandbox()
    const r = run(c, ['--version'])
    ok('F10 --version 退 0', r.code === 0, `code=${r.code}`)
    ok('F10b 是版本号', /^\d+\.\d+\.\d+/.test(r.text.trim()))
  }

  // 11) cliBool 的否定写法要在 KNOWN 里登记（P317）
  {
    const c = sandbox('p317')
    const r1 = run(c, ['search', '--no-nebula', '--no-pack', 'hello'])
    ok('P317a --no-pack 不再被判未知参数', r1.code === 0 && !r1.text.includes('不认识的参数'), `code=${r1.code}`)
    const r2 = run(c, ['search', '--no-nebula', '--no-explain', 'hello'])
    ok('P317b --no-explain 不再被判未知参数', r2.code === 0 && !r2.text.includes('不认识的参数'), `code=${r2.code}`)
    const r3 = run(c, ['update', 'p317-no-such', '--no-rewrite', '--append', 'x'])
    ok('P317c update 认 --no-rewrite（不是未知参数）', !r3.text.includes('不认识的参数'), `code=${r3.code}`)
    const r4 = run(c, ['update', 'p317-no-such', '--no-allow-shrink', '--append', 'x'])
    ok('P317d update 认 --no-allow-shrink（不是未知参数）', !r4.text.includes('不认识的参数'), `code=${r4.code}`)
    const r5 = run(c, ['forget', 'p317-no-such', '--no-stale'])
    ok('P317e forget 认 --no-stale（不是未知参数）', !r5.text.includes('不认识的参数'), `code=${r5.code}`)
    const r6 = run(c, ['search', '--no-nebula', '--pack=false', 'hello'])
    ok('P317f 正对照 --pack=false 仍可用', r6.code === 0 && !r6.text.includes('不认识的参数'), `code=${r6.code}`)
  }

  // 12) 非布尔/非数字参数缺值不许静默退回默认（P319）
  {
    const c = sandbox('p319')
    const cwd = runAt(c, ['stats', '--no-nebula', '--cwd'])
    ok('P319a --cwd 缺值退 1，不能悄悄退回进程目录', cwd.code === 1 && cwd.text.includes('--cwd') && cwd.text.includes('缺值'), `code=${cwd.code}`)
    const pdir = runAt(c, ['stats', '--no-nebula', '--project-dir'])
    ok('P319b --project-dir 缺值退 1，不能悄悄用默认目录', pdir.code === 1 && pdir.text.includes('--project-dir') && pdir.text.includes('缺值'), `code=${pdir.code}`)
    const agent = runAt(c, ['stats', '--no-nebula', '--agent'])
    ok('P319c --agent 缺值退 1，不能悄悄退回默认身份', agent.code === 1 && agent.text.includes('--agent') && agent.text.includes('缺值'), `code=${agent.code}`)
    const level = runAt(c, ['stats', '--no-nebula', '--level'])
    ok('P319d --level 缺值退 1，不能当没给', level.code === 1 && level.text.includes('--level') && level.text.includes('缺值'), `code=${level.code}`)
    const okr = runAt(c, ['stats', '--no-nebula'])
    ok('P319e 正对照：没有缺值参数照常跑', okr.code === 0 && okr.text.includes('宏记忆 · 库概况'), `code=${okr.code}`)
  }

  // 13) 路径类参数给空值不许静默退回默认（P320）
  {
    const c = sandbox('p320')
    const p = (flag, argv = ['stats', '--no-nebula', flag], c2 = c) => {
      const r = runAt(c2, argv)
      ok(`P320${p.n} --${flag.slice(2, -1) || flag} 空值不退默认`, r.code === 1 && r.text.includes(flag.slice(2, flag.indexOf('='))) && r.text.includes('缺值'), `code=${r.code}`)
    }
    p.n = 'a'; p('--cwd=')
    p.n = 'b'; p('--project-dir=')
    p.n = 'c'; p('--data-dir=')
    p.n = 'd'; p('--home-dir=')
    const file = runAt(c, ['uninstall', '--no-nebula', '--file='])
    ok('P320e --file= 空值不退默认 AGENTS.md', file.code === 1 && file.text.includes('--file') && file.text.includes('缺值'), `code=${file.code}`)
    const blank = runAt(c, ['stats', '--no-nebula', '--cwd=   '])
    ok('P320f --cwd 纯空白也退 1', blank.code === 1 && blank.text.includes('--cwd') && blank.text.includes('缺值'), `code=${blank.code}`)
    const good = runAt(c, ['stats', '--no-nebula', `--cwd=${c.ws}`])
    ok('P320g 正对照：合法 --cwd 照常运行', good.code === 0 && good.text.includes('宏记忆 · 库概况'), `code=${good.code}`)
  }

  // 14) --开关=true 不能被当成字符串而静默失效（P321）
  {
    const a = sandbox('p321a')
    const b = sandbox('p321b')
    const seedA = run(a, ['remember', 'P321EXTRA 只该在 A 里', '--project', '探针', '--keywords', 'p321', '--importance', '2', '--no-nebula'])
    const seedB = run(b, ['remember', 'P321SEED B 的种子', '--project', '探针', '--keywords', 'p321', '--importance', '2', '--no-nebula'])
    const file = join(a.ws, 'p321.jsonl')
    const ex = run(a, ['export', '--format', 'jsonl', '--to', file])
    const pv = run(b, ['import', file, '--no-nebula'])
    const stamp = (pv.text.match(/--apply=([0-9a-f]{8})/) ?? [])[1] ?? ''
    ok('P321a 夹具：导出与预览给出 8 位印', seedA.code === 0 && seedB.code === 0 && ex.code === 0 && pv.code === 0 && stamp.length === 8, `export=${ex.code} preview=${pv.code} stamp=${stamp}`)
    const dr = run(b, ['import', file, `--apply=${stamp}`, '--dry-run=true', '--no-nebula'])
    ok('P321b --dry-run=true 必须只预览', dr.code === 0 && dr.text.includes('预览：') && !dr.text.includes('导入完成'), `code=${dr.code} head=${dr.text.trim().split('\n')[0]}`)
    const check = join(b.ws, 'after.jsonl')
    run(b, ['export', '--format', 'jsonl', '--to', check])
    const after = existsSync(check) ? readFileSync(check, 'utf8') : ''
    ok('P321c --dry-run=true 时库里没有多出 P321EXTRA', after.includes('P321SEED') && !after.includes('P321EXTRA'), `bytes=${after.length}`)

    const c = sandbox('p321d')
    const init = run(c, ['init', '--agents=true', '--no-nebula'])
    const agents = join(c.ws, 'AGENTS.md')
    ok('P321d init --agents=true 真写 AGENTS.md 围栏', init.code === 0 && existsSync(agents) && readFileSync(agents, 'utf8').includes('<!-- macro-memory:begin'), `code=${init.code}`)

    const j = run(c, ['stats', '--no-nebula', '--json=true'])
    ok('P321e stats --json=true 输出仍是 JSON', j.code === 0 && j.text.trim().startsWith('{'), `code=${j.code} head=${j.text.trim().slice(0, 40)}`)
    const jb = run(c, ['stats', '--no-nebula', '--json'])
    ok('P321f 正对照：裸 --json 仍输出 JSON', jb.code === 0 && jb.text.trim().startsWith('{'), `code=${jb.code}`)
  }
} finally {
  for (const d of made) {
    try { rmSync(d, { recursive: true, force: true }) } catch {}
  }
}

console.log(`\n${pass}/${pass + fail} 通过`)
if (fail > 0) {
  console.log('FAILED:')
  for (const b of bad) console.log('  - ' + b)
  process.exit(1)
}
