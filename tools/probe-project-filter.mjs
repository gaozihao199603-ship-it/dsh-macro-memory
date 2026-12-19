import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './_root.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'p575-project-filter-'))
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
const registryModule = await import(pathToFileURL(join(root, 'lib', 'macro', 'project-registry.js')).href)
const eng = await createMacroEngine({ dataDir, homeDir: home, projectDir: '.dsh-meow', meow: { autoMigrate: false }, withNebula: false })
const as = { cwd: ws, agentId: 'probe-p575' }
const T1 = '旧目录留下香草种子清单'
const T2 = '旧拼写保存罗勒育苗笔记'
const T3 = '归一名保存薄荷浇水周期'
const T4 = '别的花园记录鼠尾草修剪'
const Q = '薄荷色温室'
async function remember(project, title, keywords) {
  const result = await eng.call('memory_remember', { level: 'fact', project, content: `薄荷色温室：${title}。`, keywords: [Q, ...keywords], importance: 3 }, as)
  if (!result.text.includes('id=')) throw new Error(`seed failed: ${result.text.slice(0, 200)}`)
}
async function search(args) {
  return (await eng.call('memory_search', args, as)).text
}
function hasAll(text, expected, absent = []) {
  return expected.every((one) => text.includes(one)) && absent.every((one) => !text.includes(one))
}
try {
  await remember('garden-notes', T4, ['鼠尾草', '修剪'])
  await remember('pantry', T1, ['香草种子', '旧目录'])
  await remember('Other_App', T2, ['罗勒育苗', '旧拼写'])
  registryModule.writeProjectRegistry({ workspace: ws, dir: '.dsh-meow' }, {
    aliases: { pantry: { canonical: 'other-app', from: 'pantry', source: 'manual' } },
  })
  await remember('pantry', T3, ['薄荷浇水', '归一名'])
  const names = [T1, T2, T3]
  const both = [...names, 'pantry']
  const aliasTests = [
    ['P575a 显式旧别名同时命中存量旧名、安全变体和归一新写入', { query: Q, project: 'pantry', k: 10 }],
    ['P575b 显式规范名同时命中归一新写入和存量旧别名', { query: Q, project: 'other-app', k: 10 }],
    ['P575c 显式大小写变体按同一项目归并', { query: Q, project: 'other_app', k: 10 }],
    ['P575d 显式多项目保留两个身份的结果', { query: Q, project: 'pantry,garden-notes', k: 10 }],
  ]
  for (const [name, args] of aliasTests) {
    const text = await search(args)
    if (name.startsWith('P575a')) {
      check(name, hasAll(text, names, [T4]), text.slice(-1600))
      check('P575e 显式别名过滤不改写回执里的用户输入', !text.includes('pantry,other-app'), text.slice(0, 700))
    } else if (name.startsWith('P575d')) {
      check(name, hasAll(text, [...names, T4]), text.slice(-1600))
    } else {
      check(name, hasAll(text, names, [T4]), text.slice(-1600))
    }
  }
  const unknown = await search({ query: Q, project: 'unregistered-garden', k: 10 })
  check('P575f 未登记且无安全变体匹配的项目名保持硬过滤', ![T1, T2, T3, T4].some((one) => unknown.includes(one)), unknown.slice(-1000))
  const pantryList = await search({ mode: 'list', project: 'pantry', k: 10, content_max: 120 })
  check('P575g list 显式旧别名列全同一项目且排除别的项目', hasAll(pantryList, names, [T4]), pantryList.slice(0, 1600))
  check('P575h list 仍显示调用者给的项目名', pantryList.includes('project=pantry') && !pantryList.includes('project=pantry,other-app'), pantryList.split('\n')[0])
  const canonicalList = await search({ mode: 'list', project: 'other-app', k: 10, content_max: 120 })
  check('P575i list 显式规范名含存量旧别名', hasAll(canonicalList, names, [T4]), canonicalList.slice(0, 1600))
  const starList = await search({ mode: 'list', project: '*', k: 10, content_max: 120 })
  check('P575j list 星号通配仍列全部项目', hasAll(starList, [...names, T4]), starList.slice(0, 1600))

  const { projectIndex, storedProjectNames } = await import(pathToFileURL(join(root, 'lib', 'macro', 'projects.js')).href)
  const scopeIndex = projectIndex({ workspace: ws, dir: '.dsh-meow' })
  const stored = storedProjectNames({ workspace: ws, dir: '.dsh-meow' })
  check('P575m 轻量项目名清单含全部库存拼写、不含别的项目或全局空项', ['pantry', 'other-app', 'Other_App', 'garden-notes'].every((one) => stored.includes(one)) && !stored.includes(''), JSON.stringify(stored))
  const expanded = registryModule.expandProjectFilter?.('pantry', { workspace: ws, dir: '.dsh-meow', index: scopeIndex, registry: registryModule.readProjectRegistry({ workspace: ws, dir: '.dsh-meow' }) })
  check('P575k 别名解析把请求名、注册旧名和库内变体纳入内部过滤', typeof expanded === 'string' && ['pantry', 'other-app', 'Other_App'].every((one) => expanded.split(',').includes(one)) && !expanded.split(',').includes('garden-notes'), String(expanded))
  const { graphFiltersOf, filterGraphNodes } = await import(pathToFileURL(join(root, 'lib', 'macro', 'graphfilter.js')).href)
  const gf = graphFiltersOf({ project: expanded ?? 'pantry' })
  const fakeNodes = [['fact', 'a'], ['fact', 'b'], ['fact', 'c'], ['fact', 'd'], ['fact', 'e']]
  const rows = new Map([
    ['fact\0a', { project: 'pantry', status: 'active', created_at: Date.now() }],
    ['fact\0b', { project: 'Other_App', status: 'active', created_at: Date.now() }],
    ['fact\0c', { project: 'other-app', status: 'active', created_at: Date.now() }],
    ['fact\0d', { project: 'garden-notes', status: 'active', created_at: Date.now() }],
    ['fact\0e', { project: '全局', status: 'active', created_at: Date.now() }],
  ])
  const filtered = filterGraphNodes(fakeNodes.map(([level, id]) => ({ level, id })), { filters: gf, rows })
  check('P575l 图节点本地复核接受同一项目的各种存量拼写、排除别的项目、保留全局条目', filtered.nodes.map((n) => n.id).join(',') === 'a,b,c,e', JSON.stringify(filtered))

} catch (err) {
  failed += 1
  console.log(`FAIL P575 probe crashed :: ${err?.stack ?? err}`)
} finally {
  try { await eng.close() } catch {}
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {}
}
console.log(`P575 ${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
