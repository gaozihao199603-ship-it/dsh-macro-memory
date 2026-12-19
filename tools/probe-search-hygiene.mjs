import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'
const tmp = mkdtempSync(join(tmpdir(), 'p568-hygiene-'))
const ws = join(tmp, 'ws')
const home = join(tmp, 'home')
const dataDir = join(tmp, 'data')
for (const dir of [ws, home, dataDir, join(tmp, 'dsh-home', 'storages')]) mkdirSync(dir, { recursive: true })
process.env.DSH_HOME = join(tmp, 'dsh-home')
process.env.MEOW_DENSE = '0'

let passed = 0
let failed = 0
function check(name, ok, detail = '') {
  if (ok) passed += 1
  else failed += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ` :: ${detail}`}`)
}

const { createMacroEngine } = await import(pathToFileURL(join(root, 'lib', 'core', 'engine.js')).href)
const eng = await createMacroEngine({ dataDir, homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false }, withNebula: false })
const as = { cwd: ws, agentId: 'probe-p568' }
try {
  const seeds = [
    ['fact', { content: '发布前检查数据库备份和回滚副本，确认恢复演练成功，再开始部署。发布前检查数据库备份是必须步骤，负责人需要记录结果。每次发布前检查数据库备份都要确认备份时间、校验值和负责人签字，发现缺失立即停止部署。', importance: 4, keywords: ['发布前检查', '数据库备份', '回滚', '恢复演练', '部署'] }],
    ['lesson', { content: '发布前检查数据库备份时先验证恢复：仅看到备份文件不算完成，要在隔离目录实际恢复并核对数据。', importance: 4, keywords: ['发布前检查', '数据库备份', '恢复验证', '回滚'] }],
    ['fact', { content: '发布前检查数据库备份与回滚脚本，灰度发布先从百分之五流量开始，观察错误率。', importance: 3, keywords: ['发布前检查', '数据库备份', '灰度', '错误率'] }],
    ['lesson', { content: '发布前检查数据库备份和回滚，同时确认端口与凭证配置，避免连接旧环境。', importance: 3, keywords: ['发布前检查', '数据库备份', '端口', '凭证'] }],
    ['fact', { content: '发布前检查数据库备份的旧临时快照，已经过期。', importance: 4, keywords: ['发布前检查', '数据库备份', '旧快照'], expires_hint: '2020-01-01' }],
    ['lesson', { content: '发布前检查数据库备份的重复记录。', importance: 2, keywords: ['发布前检查', '数据库备份', '重复'] }],
  ]
  const ids = []
  for (const [level, args] of seeds) {
    const result = await eng.call('memory_remember', { level, project: 'fixture-p568', ...args }, as)
    const id = result.text.match(/id=([a-zA-Z0-9_-]+)/)?.[1]
    if (!id) throw new Error(`seed failed: ${result.text.slice(0, 200)}`)
    ids.push(id)
  }
  const expired = ids[4]
  const duplicate = await eng.call('memory_remember', { level: 'lesson', project: 'fixture-p568', ...seeds[5][1] }, as)
  const duplicateId = duplicate.text.match(/id=([a-zA-Z0-9_-]+)/)?.[1]

  async function search(args) {
    const result = await eng.call('memory_search', { query: '发布前检查数据库备份', expand: false, ...args }, as)
    const rows = result.text.split(/\r?\n/).filter((line) => /^\[\d+\] \[/.test(line)).map((line) => line.match(/^\[\d+\] \[[^\]]+\] \[([^\]]+)\]/)?.[1] ?? '')
    return { text: result.text, rows }
  }

  const plain = await search({ k: 5, content_max: 300 })
  check('P568a 本地检索里已过期命中排到未过期命中之后', plain.rows.length >= 2 && plain.rows.at(-1) === expired && !plain.rows.slice(0, -1).includes(expired), plain.rows.join(','))
  check('P568a 过期只降序保留，并如实说明没有删除', plain.text.includes('只是排到后面；没有删除') && plain.text.includes('1 条已过期'), plain.text.slice(-200))

  const tight = await search({ k: 5, content_max: 300, budget: 500 })
  const changed = tight.text.match(/content_max 300→(\d+)/)
  const effectiveCm = changed?.[1] ?? ''
  check('P568b 预算重查后仍保持未过期优先', tight.rows.length >= 2 && tight.rows.at(-1) === expired && !tight.rows.slice(0, -1).includes(expired), tight.rows.join(','))
  check('P568b 截断标签使用预算实际生效的 content_max', effectiveCm !== '' && tight.text.includes(`已截断到 ${effectiveCm} 字`) && !tight.text.includes('已截断到 300 字'), `${tight.text.match(/按 500[^\n]*|摘要，全文[^\n]*|已截断到[^\n]*/g)?.join(' | ')}`)
  check('P568b 紧预算仍保留多条而不是只留一条', tight.rows.length >= 2, `${tight.rows.length} 条`)

  const onlyExpired = await search({ k: 1, content_max: 60 })
  check('P568c 命中全过期时不谎称排到了后面', onlyExpired.rows.length === 1 && onlyExpired.rows[0] === expired && onlyExpired.text.includes('本次命中的都已过期') && !onlyExpired.text.includes('只是排到后面'), onlyExpired.text.slice(-220))

  check('P568d 逐字重复写入复用原 id，不生成第二条', duplicateId === ids[5] && plain.rows.filter((id) => id === ids[5]).length <= 1, `${ids[5]} / ${duplicateId}`)
} finally {
  await eng.close()
  rmSync(tmp, { recursive: true, force: true })
}
console.log(`${passed} passed, ${failed} failed`)
process.exitCode = failed === 0 ? 0 : 1
