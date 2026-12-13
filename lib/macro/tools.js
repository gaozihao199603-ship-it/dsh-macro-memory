/**
 * macro-memory 的统一工具面装配器：把 9 个 `defs/*.js` 拼成工具数组。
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
import { createProject } from './defs/project.js'
import { createLink } from './defs/link.js'
import { createDream } from './defs/dream.js'
import { createAdmin } from './defs/admin.js'
import { createAudit } from './defs/audit.js'
import { withVisibility } from './visibility.js'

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

/**
 * [local-patch 2026-12-13 P98] 只有 memory_search / memory_read 认 as_of。
 *
 * 其余工具收到 as_of 时既不报错也不提，等于把「写进昨天」「按那一刻看项目」这种
 * 不可能的要求当成照办了。这里只在参数真给了的时候补一句，正常调用一字不改。
 */
const AS_OF_READERS = new Set(['memory_search', 'memory_read'])

function asOfNote(name) {
  if (name === 'memory_remember' || name === 'memory_update') {
    return `\n\n（as_of 在 ${name} 上不生效：写入总是记在当前时刻。要回看某一刻，用 memory_search / memory_read 的 as_of。）`
  }
  return `\n\n（as_of 在 ${name} 上不生效：只有 memory_search / memory_read 认它；这次是按当前状态做的。）`
}

/**
 * [local-patch 2026-12-13 P99] private 不是按条设的开关。
 *
 * 可见性由宿主按 agent 与该层默认算（config.visibility / SCOPES），调用参数里没有
 * private / visibility 这一位。用户写 `private: true` 时若一声不吭，他会以为这条
 * 只有自己看得见，实际照旧进了共享库——这比参数写错的代价大得多。
 */
const PRIVACY_ARGS = ['private', 'visibility', 'public', 'shared']
const PRIVACY_NOTE =
  '\n\n（这条工具没有按条设可见性的开关：private 由宿主按 agent 与层配置算（config.visibility / 各层默认），不看调用参数。这次按当前配置处理了。）'

function privacyNote(args, def) {
  const props = def?.parameters?.properties ?? {}
  const hit = PRIVACY_ARGS.filter((k) => args?.[k] !== undefined && props[k] === undefined)
  return hit.length === 0 ? '' : PRIVACY_NOTE
}

function withArgNotes(def) {
  if (!def || typeof def.execute !== 'function') return def
  return {
    ...def,
    async execute(args, exec) {
      const r = await def.execute(args, exec)
      let note = ''
      if (!AS_OF_READERS.has(def.name)) {
        const asOf = args?.as_of
        if (typeof asOf === 'string' && asOf.trim() !== '') note += asOfNote(def.name)
      }
      note += privacyNote(args, def)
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

export function createUnifiedTools({ bridge, config = {}, meowDir, rerankState = () => null, denseState = () => null }) {
  const flow = createLinkFlow({ bridge, config })

  return [
    createRemember({ flow, config, meowDir }),
    createUpdate({ flow, config, meowDir }),
    createSearch({ flow, config, meowDir, rerankState, denseState }),
    createRead({ flow, config, meowDir }),
    createProject({ flow, config, meowDir }),
    createLink({ flow, meowDir }),
    createDream({ flow, config, meowDir }),
    createAdmin({ flow, bridge, config, meowDir }),
    createAudit({ flow, config, meowDir }),
  ].map((def) => withArgNotes(withVisibility(withRequiredArgs(def), meowDir)))
}

/**
 * 兼容别名：把子插件原来的工具原样暴露（默认关）。
 * 只在主人明确要做 A/B 对比或第三方提示词还写着 nebula_* 时才打开。
 */
export function createAliasTools({ bridge, meowDir }) {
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
          return r.text
        },
      },
      meowDir,
    ),
  )
}
