/**
 * macro-memory 的统一工具面装配器：把 10 个 `defs/*.js` 拼成工具数组。
 *
 * 规矩（DESIGN §7 R2）：写路径一律复用子插件自己的工具定义，
 * 这里只做「选哪个子插件工具 + 参数路由 + 结果拼接」，绝不重写记忆逻辑。
 *
 * 0.2.5 起工具定义按「一个工具一个文件」放在 `lib/macro/defs/`，
 * 本文件只剩装配 + 兼容别名；加点工具时改一个文件、在下面 push 一行即可（DESIGN §16）。
 */
import { TEXT_OUT } from './shared.js'
import { createLinkFlow } from './linkflow.js'
import { createRemember } from './defs/remember.js'
import { createUpdate } from './defs/update.js'
import { createSearch } from './defs/search.js'
import { createRead } from './defs/read.js'
import { createGraph } from './defs/graph.js'
import { createProject } from './defs/project.js'
import { createLink } from './defs/link.js'
import { createDream } from './defs/dream.js'
import { createAdmin } from './defs/admin.js'
import { createAudit } from './defs/audit.js'
import { withVisibility } from './visibility.js'
import { argNotes } from './argnotes.js'
import { redactOutput } from './redact.js'
import { workspaceOfExec } from './dreamledger.js'
import { assertSafeMemoryDbPath } from '../../vendor/meow-memory/lib/index.js'

export { LEVELS, PROJECT_SUBCATEGORIES, neighborSection } from './shared.js'
export { LINKS_SCHEMA, normalizeLinks } from './linkflow.js'

/**
 * 必填参数的前置自证：schema 里写着 required，但协议层不校验它（0.19.0 · F50 实测：
 * `memory_remember` 连续 9 次调用整段没发 keywords，到 meow 深处才报「参数必填」，
 * 回执里看不出「这次到底收到了什么」，照着重试还是照样漏）。
 *
 * 关卡设在装配层——按各工具**自己声明的** required 查，一处代码管九支工具，不往
 * 每个 defs/*.js 里抄一遍。只管「字段根本不存在」；空数组与坏形状仍交下游报（那边
 * 会带 received），两道判据不混成一道。
 *
 * 报错必须带两样：缺了谁、实收了哪些键——这两句就是「漏发」与「写错名」的分界线。
 */
const REQUIRED_HINTS = {
  'memory_remember.keywords':
    '请带上 8–13 个检索关键词的字符串数组再调一次；关键词用内容里真实出现过的词，不要拿项目名凑数。',
}

/**
 * 自己就能说得更具体的工具，别让通用关卡抢在它前面：
 * memory_link 缺参时按 a / b / action 三态分别点名（「缺 b（终点记忆的 id）」比「缺少必填参数」
 * 有用得多），那套措辞是它自己的判据，关卡照旧让路。
 */
const GATE_SKIP = new Set(['memory_link'])

function withArgNotes(def, meowDir) {
  if (!def || typeof def.execute !== 'function') return def
  return {
    ...def,
    async execute(args, exec) {
      const workspace = workspaceOfExec(exec)
      const ownBudgetGuard = def.name === 'memory_admin' && args?.action === 'inject_budget'
      if (workspace !== '' && !ownBudgetGuard) {
        let dir = '.dsh-meow'
        try {
          const raw = typeof meowDir === 'function' ? meowDir() : meowDir
          if (typeof raw === 'string' && raw.trim() !== '') dir = raw
        } catch {
          // 回落到默认目录，让存储层按同一条规则检查。
        }
        try {
          assertSafeMemoryDbPath(workspace, dir)
        } catch (err) {
          if (err?.code === 'MEOW_STORAGE_LINKED') return `这次没读写记忆：${err.message}。没有打开这个路径上的记忆库；请把记忆库目录恢复成工作区内的普通目录。`
          throw err
        }
      }
      let r
      try {
        r = await def.execute(args, exec)
      } catch (err) {
        if (err?.code === 'MEOW_STORAGE_LINKED') return `这次没读写记忆：${err.message}。没有打开这个路径上的记忆库；请把记忆库目录恢复成工作区内的普通目录。`
        throw err
      }
      const note = argNotes(def.name, args, def)
      if (note === '') return r
      if (typeof r === 'string') return r + note
      if (r && typeof r === 'object' && typeof r.text === 'string') return { ...r, text: r.text + note }
      return r
    },
  }
}

function withRequiredArgs(def) {
  const required = Array.isArray(def?.parameters?.required) ? def.parameters.required : []
  if (required.length === 0) return def
  if (GATE_SKIP.has(def.name)) return def
  return {
    ...def,
    async execute(args, exec) {
      const given = args ?? {}
      const missing = required.filter((key) => given[key] === undefined || given[key] === null)
      if (missing.length > 0) {
        const got = Object.keys(given).filter((key) => given[key] !== undefined)
        const hint = REQUIRED_HINTS[`${def.name}.${missing[0]}`] ?? '请补齐后再调一次。'
        throw new Error(
          `${def.name}：这次调用缺少必填参数 ${missing.join('、')}` +
            `（实收参数：${got.length > 0 ? got.join('、') : '无'}）。${hint}`,
        )
      }
      return def.execute(args, exec)
    },
  }
}

function withRedactedOutput(def, config) {
  return {
    ...def,
    async execute(args, exec) {
      return redactOutput(await def.execute(args, exec), config.redactMode)
    },
  }
}

export function createUnifiedTools({ bridge, config = {}, meowDir, rerankState = () => null, denseState = () => null }) {
  const flow = createLinkFlow({ bridge, config })

  return [
    createRemember({ flow, config, meowDir }),
    createUpdate({ flow, config, meowDir }),
    createSearch({ flow, config, meowDir, rerankState, denseState }),
    createRead({ flow, config, meowDir }),
    createGraph({ flow, config, meowDir }),
    createProject({ flow, config, meowDir }),
    createLink({ flow, meowDir }),
    createDream({ flow, config, meowDir }),
    createAdmin({ flow, bridge, config, meowDir }),
    createAudit({ flow, config, meowDir }),
  ].map((def) => withRedactedOutput(withArgNotes(withVisibility(withRequiredArgs(def), meowDir), meowDir), config))
}

/**
 * 兼容别名：把子插件原来的工具原样暴露（默认关）。
 * 只在主人明确要做 A/B 对比或第三方提示词还写着 nebula_* 时才打开。
 */
export function createAliasTools({ bridge, meowDir, config = {} }) {
  const wanted = [
    'memory_find_similar',
    'memory_home',
    'nebula_recall',
    'nebula_inspect',
    'nebula_link',
    'nebula_path',
    'nebula_stats',
    'nebula_hygiene',
    'nebula_bridge',
    'nebula_sources',
    'nebula_ingest',
  ]
  return wanted.map((name) =>
    withVisibility(
      {
        name,
        description: `兼容别名 → 建议改用 memory_* 统一工具（原 ${name}）。`,
        parameters: { type: 'object', additionalProperties: true, properties: {} },
        output: TEXT_OUT,
        async execute(args, exec) {
          const r = await bridge.call(name, args, exec)
          return redactOutput(r.text, config.redactMode)
        },
      },
      meowDir,
    ),
  )
}
