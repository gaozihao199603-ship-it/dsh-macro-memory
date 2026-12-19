import { releaseVersions } from './projectprofile.js'

const VERSION_RE = /(?<![0-9A-Za-z])v?(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![0-9A-Za-z.])/gi
const BARE_VERSION = /^v?(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i
const WITH_PROJECT = 'fact,lesson,topic,rules,user,project'

const EXPLICIT_HISTORY = /(?:有什么|有何)(?:变化|更新|改动|不同|新增|修复)|(?:更新|变更|改动|新增|修复)(?:了)?(?:什么|哪些|啥)|(?:哪些|什么)(?:变化|更新|改动|新增|修复|新功能|特性)|(?:发布|发版|上线)(?:记录|说明|历史|了吗|过吗|了什么|了哪些)|(?:什么时候|何时)发布|正式发布|已发布|版本线|版本史|版本历史|版本说明|上一版|changelog|release notes|released|what(?:'s| was| is| are)? (?:new|changed)|what changed|what (?:features|fixes)|changes in|release history|version history/i
const VERSION_WORD = /版本|版号|这一版|这一个版|这版|(?:正式|稳定|发行|对外|公开|发布)版(?:本)?|迭代记录|发版记录|\bversions?\b|\breleases?\b|\bchangelog\b/i
const HISTORY_INTENT = /版本(?:历史|记录|线|演进|沿革|史)|(?:哪些|什么|哪个|几个).{0,8}版本|什么(?:时候)?发布|(?:最新|当前|现在)(?:的)?版本|(?:最近|近期|之前|曾经|先后|都|已经).{0,10}(?:发布|发版|发过|发布过|升级|更新|迭代|推出)|(?:发布|发版|发过|更新|迭代).{0,10}(?:哪些|什么|啥|几个|几次|历史|记录)|(?:上一版|上一版本|前版|这一版|这版).{0,24}(?:比|修了|改了|更新|变化|变更|差异|不同|新增|删除|调整)|(?:和|跟|与).{0,12}(?:上一版|上一版本|前版|另外一版).{0,12}(?:比|比较|区别|差异|不同)|(?:修了|改了|更新了|新增了|变更了)(?:什么|哪些|啥)|\b(?:version history|release history|released|releases|what changed|what(?:'s| is)? new|changes|recently|lately|previous)\b/i
const CURRENT_RELEASE = /(?:(?:现在|目前|当前|如今|眼下)(?:的)?(?:最新(?:的)?)?|最新(?:的)?|现行(?:的)?)(?:对外|公开|正式|官方|发行|稳定|生产)*(?:的)?版(?:本)?|(?:(?:现在|目前|当前|如今|眼下)(?:的)?(?:最新(?:的)?)?|最新(?:的)?)(?:对外|公开|正式|官方|发行|稳定|生产)+(?:的)?发布(?:版)?|(?:最新|当前|目前|现在)(?:的)?(?:发布|发版)(?:的)?(?:是|为|到|到哪|什么|哪个|哪一个|多少)|\b(?:what(?:'s| is| are)?|which)\b.{0,36}\b(?:latest|current|newest|official|stable|production)\b.{0,24}\b(?:release|version)\b|\b(?:latest|current|newest|most recent)\s+(?:official\s+|stable\s+|production\s+|public\s+)?(?:release|version)\b/i
const TECHNICAL_ATTRIBUTE = /依赖|要求|兼容|安装包|安装位置|下载|配置|环境|端口|占用|性能|体积|大小|用法|怎么用|如何使用|如何安装|怎么安装|如何升级|怎么升级|已知问题|漏洞|报错|故障|\b(?:depend(?:s|ency|encies)?|require(?:s|d|ment|ments)?|install(?:ation|er)?|compatib(?:le|ility)|environment|config(?:uration)?|size|download|how to (?:install|use|configure|upgrade)|known issues?|bugs?|errors?)\b/i

const RELEASE_TERMS = '发布 版本 发版 里程碑 release changelog'
const HISTORY_TERMS = '发布 版本 发版 里程碑 版本线 变更 更新 release changelog version history milestone'
const CURRENT_TERMS = '最新 当前 正式发布 版本 发版 里程碑 release'

function versionOf(m) {
  return `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}`
}

export function planVersionRecall(query) {
  if (typeof query !== 'string') return null
  const text = query.trim()
  if (text === '') return null
  const versions = [...text.matchAll(VERSION_RE)].map(versionOf).filter((one, i, all) => all.indexOf(one) === i)
  if (versions.length > 0) {
    const bare = BARE_VERSION.exec(text)
    if (bare !== null) return { kind: 'version', versions, query: versionOf(bare) }
    if (!EXPLICIT_HISTORY.test(text)) return null
    return { kind: 'release', versions, query: `${versions.join(' ')} ${RELEASE_TERMS}` }
  }
  if (TECHNICAL_ATTRIBUTE.test(text)) return null
  if (VERSION_WORD.test(text) && HISTORY_INTENT.test(text)) {
    return { kind: 'history', versions: [], query: HISTORY_TERMS }
  }
  if (CURRENT_RELEASE.test(text)) {
    return { kind: 'current', versions: [], query: CURRENT_TERMS }
  }
  return null
}

export function versionAllowsExpand(plan, args) {
  if (plan === null) return true
  return args !== null && typeof args === 'object' && args.expand !== undefined && args.expand !== null
}

export function versionSearchArgs(args) {
  if (args === null || typeof args !== 'object' || typeof args.query !== 'string') return args
  if (typeof args.docScope === 'string' && args.docScope.trim() !== '') return args
  if (typeof args.level === 'string' && args.level.trim() !== '') return args
  const plan = planVersionRecall(args.query)
  if (plan === null) return args
  const next = { ...args, query: plan.query, level: WITH_PROJECT }
  if (plan.kind === 'history' || plan.kind === 'current') {
    if (next.band_keep === undefined || next.band_keep === null) next.band_keep = false
    if (next.min_rel === undefined || next.min_rel === null) next.min_rel = 0
  }
  return next
}

export function orderVersionHits(hits, plan) {
  if (plan === null || !Array.isArray(hits) || hits.length < 2) return hits
  const requested = new Set(plan.versions)
  const releases = []
  const others = []
  hits.forEach((hit, index) => {
    const versions = hit?.level === 'project' ? releaseVersions(hit) : []
    if (versions.length === 0) others.push({ hit, index })
    else releases.push({ hit, index, versions })
  })
  if (releases.length === 0) return hits
  const wanted = (one) => one.versions.some((version) => requested.has(version))
  releases.sort((a, b) => {
    const priority = Number(wanted(b)) - Number(wanted(a))
    if (priority !== 0) return priority
    const av = a.versions.map((v) => v.split('.').map(Number))
    const bv = b.versions.map((v) => v.split('.').map(Number))
    for (let i = 0; i < Math.max(av.length, bv.length); i += 1) {
      for (let j = 0; j < 3; j += 1) {
        const d = (bv[i]?.[j] ?? -1) - (av[i]?.[j] ?? -1)
        if (d !== 0) return d
      }
    }
    return a.index - b.index
  })
  return [...releases.map((one) => one.hit), ...others.map((one) => one.hit)]
}
