// P162：命令退出码非 0 是「真失败」，但宿主只把工具崩溃标 isError。
// 连续三次非零退出才算卡住（单次失败、失败后改对都不进事故账）。
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const { scanTurn, incidentOf, incidentLines, composeReflectText } = await import(
  pathToFileURL(join(root, 'vendor', 'meow-memory', 'lib', 'index.js')).href
)

let pass = 0
let fail = 0
const rows = []
function ok(name, cond, detail = '') {
  if (cond) {
    pass++
    rows.push(`PASS  ${name}`)
  } else {
    fail++
    rows.push(`FAIL  ${name}  ${detail}`)
  }
}

function call(id, name) {
  return { type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'tool-call', id, name }] } } }
}
function result(id, text, isError = false) {
  return { type: 'tool/result', data: { message: { role: 'tool', toolCallId: id, isError, content: [{ type: 'text', text }] } } }
}
function turn(seq) {
  return [{ type: 'turn/start', data: { turn: 1 } }, ...seq]
}

const shell = (n) => result(`c${n}`, `boom ${n}\n[exit code: 1]`)

// C1 连续五次 pwsh 非零退出 → cmd-stuck
{
  const t = scanTurn(turn([call('c1', 'pwsh'), shell(1), call('c2', 'pwsh'), shell(2), call('c3', 'pwsh'), shell(3), call('c4', 'pwsh'), shell(4), call('c5', 'pwsh'), shell(5)]))
  const inc = incidentOf({ ...t, cue: 0 }, 'stop')
  ok('C1 连续五次命令失败被数出来', t.exitFails === 5 && t.worstExitStreak === 5 && t.exitFailTool === 'pwsh', JSON.stringify({ e: t.exitFails, w: t.worstExitStreak, tool: t.exitFailTool }))
  ok('C1 事故判为 cmd-stuck（level 2）', inc.level === 2 && inc.kinds.includes('cmd-stuck'), JSON.stringify(inc.kinds))
  const lines = incidentLines(inc, null).join('\n')
  ok('C1 报文说明这是退出码、不是工具错误', lines.includes('命令非零退出') && lines.includes('宿主不把退出码当工具错误'), lines.slice(0, 120))
}

// C2 失败四次后成功 → 不算卡住（3 次太容易撞上正常调试）
{
  const t = scanTurn(turn([call('c1', 'pwsh'), shell(1), call('c2', 'pwsh'), shell(2), call('c3', 'pwsh'), shell(3), call('c4', 'pwsh'), shell(4), call('c5', 'pwsh'), result('c5', 'ok\n[exit code: 0]')]))
  const inc = incidentOf({ ...t, cue: 0 }, 'stop')
  ok('C2 四次失败后改对不算卡住', t.exitFails === 4 && t.worstExitStreak === 4 && inc.level === 0, JSON.stringify({ e: t.exitFails, w: t.worstExitStreak, level: inc.level }))
}

// C3 成功把连击打断
{
  const t = scanTurn(turn([call('c1', 'pwsh'), shell(1), call('c2', 'pwsh'), result('c2', 'ok\n[exit code: 0]'), call('c3', 'pwsh'), shell(3), call('c4', 'pwsh'), shell(4)]))
  ok('C3 中间的成功能打断连击', t.exitFails === 3 && t.worstExitStreak === 2, JSON.stringify({ e: t.exitFails, w: t.worstExitStreak }))
}

// C4 非 shell 工具的正文里出现 exit code 不算
{
  const t = scanTurn(turn([call('r1', 'read'), result('r1', 'file body\n[exit code: 1]'), call('r2', 'read'), result('r2', 'x\n[exit code: 1]'), call('r3', 'read'), result('r3', 'y\n[exit code: 1]')]))
  ok('C4 非 shell 工具不按退出码计数', t.exitFails === 0 && t.worstExitStreak === 0, JSON.stringify({ e: t.exitFails }))
}

// C5 退出码写在中间不算（只认结尾那行）
{
  const t = scanTurn(turn([call('c1', 'pwsh'), result('c1', 'log says [exit code: 1] but then finished\nall good')]))
  ok('C5 只在结尾认退出码', t.exitFails === 0, String(t.exitFails))
}

// C6 工具崩溃（isError）照旧计 retry-storm / memory-error
{
  const t = scanTurn(turn([call('m1', 'memory_remember'), result('m1', 'oops', true), call('m2', 'memory_remember'), result('m2', 'oops', true)]))
  const inc = incidentOf({ ...t, cue: 0 }, 'stop')
  ok('C6 isError 仍是独立信号（memory-error）', t.toolErrors === 2 && t.memoryErrors === 2 && inc.kinds.includes('memory-error') && inc.kinds.includes('retry-storm'), JSON.stringify(inc.kinds))
}

// C7 没有失败时不多话
{
  const t = scanTurn(turn([call('c1', 'pwsh'), result('c1', 'ok\n[exit code: 0]')]))
  const inc = incidentOf({ ...t, cue: 0 }, 'stop')
  ok('C7 一切正常时没有 cmd 行', inc.level === 0 && !incidentLines(inc, null).some((one) => one.includes('命令非零退出')), JSON.stringify(inc))
}

// C8 反思预算：长轮次不再只剩结尾 3,000 字
{
  const long = `HEAD-MARK-${'甲'.repeat(20000)}-TAIL-MARK-${'乙'.repeat(200)}`
  const text = composeReflectText('反思提示', long, [])
  ok('C8 反思摘录给到 12,000 字', text.length > 11000 && text.includes('TAIL-MARK') && text.includes('HEAD-MARK') === false, `len=${text.length} head=${text.includes('HEAD-MARK')}`)
}

console.log(rows.join('\n'))
console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
