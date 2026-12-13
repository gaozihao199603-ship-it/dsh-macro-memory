/**
 * 参数照面：说法只在参数真给了的时候加一句，正常调用一字不改。
 *
 * 三个补丁在这里合流——as_of 的适用面（P98）、private 不是调用参数（P99）、
 * 参数跑错工具要说清归属（P100）。放在单独文件里是因为 tools.js 有一条「不再肥大」
 * 的结构判据，这些说明属于出口措辞，不属于装配逻辑。
 */
const AS_OF_READERS = new Set(['memory_search', 'memory_read'])

export function asOfNote(name) {
  if (name === 'memory_remember' || name === 'memory_update') {
    return `\n\n（as_of 在 ${name} 上不生效：写入总是记在当前时刻。要回看某一刻，用 memory_search / memory_read 的 as_of。）`
  }
  return `\n\n（as_of 在 ${name} 上不生效：只有 memory_search / memory_read 认它；这次是按当前状态做的。）`
}

const PRIVACY_ARGS = ['private', 'visibility', 'public', 'shared']
const PRIVACY_NOTE =
  '\n\n（这条工具没有按条设可见性的开关：private 由宿主按 agent 与层配置算（config.visibility / 各层默认），不看调用参数。这次按当前配置处理了。）'

export function privacyNote(args, def) {
  const props = def?.parameters?.properties ?? {}
  const hit = PRIVACY_ARGS.filter((k) => args?.[k] !== undefined && props[k] === undefined)
  return hit.length === 0 ? '' : PRIVACY_NOTE
}

const KEY_OWNERS = { restore: 'memory_update', context: 'memory_search', neighbors: 'memory_read' }

export function ownerNote(name, args, def) {
  const props = def?.parameters?.properties ?? {}
  const notes = []
  for (const [key, owner] of Object.entries(KEY_OWNERS)) {
    if (args?.[key] === undefined || props[key] !== undefined || owner === name) continue
    const how = key === 'restore' ? `memory_update({ id, restore: N })` : `${owner}({ …, ${key}: N })`
    notes.push(`（「${key}」是 ${owner} 的参数，${name} 不认——这次没有按它做。要用就调 ${how}。）`)
  }
  return notes.join('')
}

export function argNotes(name, args, def) {
  let note = ''
  if (!AS_OF_READERS.has(name)) {
    const asOf = args?.as_of
    if (typeof asOf === 'string' && asOf.trim() !== '') note += asOfNote(name)
  }
  return note + privacyNote(args, def) + ownerNote(name, args, def)
}
