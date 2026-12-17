import { TEXT_OUT, countParam, neighborSection, neighborGapNote } from '../shared.js'
import { cardTitle } from '../panel.js'
import { workspaceOfExec } from '../dreamledger.js'
import { successionNote } from '../chain.js'
import { provenanceNote } from '../provenance.js'
import { anchorNote } from '../anchors.js'
import { slotsNote } from '../slots.js'
import { expiryNoteFor, expiryOn } from '../expiry.js'
import { treeNote } from '../tree.js'
import { consolidatedNote } from './read.js'

export const GRAPH_APP_PATH = '/api/memory-nebula/app'
export const GRAPH_NEIGHBORS_DEFAULT = 6
export const GRAPH_NEIGHBORS_MAX = 40

export function graphDeepLink(id) {
  return `${GRAPH_APP_PATH}?focus=${encodeURIComponent(String(id ?? '').trim())}`
}

export function createGraph({ flow, config = {}, meowDir = () => '.dsh-meow' }) {
  return {
    name: 'memory_graph',
    description:
      '把一条记忆作为焦点呈现：给出正文、归属附注、父子树和星图邻居，并附带可点击的星图深链——打开现有星图面板并定位到这条记忆。只读，不改库、不改图。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', description: '记忆 id（完整 id 或唯一短前缀）。' },
        neighbors: {
          type: 'integer',
          description: `星图里最多列多少条直接邻居，默认 ${GRAPH_NEIGHBORS_DEFAULT}；0=不列邻居，只给聚焦卡片和深链。`,
        },
      },
      required: ['id'],
    },
    output: TEXT_OUT,
    async execute(args = {}, exec) {
      const main = await flow.call('memory_read', { id: args.id }, exec)
      let said = String(main.text ?? '').trim()
      if (said.length === 0) {
        return '读取这次没有任何回执（既没有正文，也没说为什么没有）——这不是「这条记忆是空的」：先用 memory_search 或 memory_project 确认 id，再试一次。'
      }
      if (main.value?.found === false) return said
      const readId = String(main.value?.id ?? args.id).trim()
      const dir = typeof meowDir === 'function' ? meowDir() : meowDir
      const workspace = workspaceOfExec(exec)
      const hidden = exec?.visibility?.hidden ?? null
      await flow.flushLinks(exec)

      const chain = successionNote({ workspace, dir, id: readId, hidden })
      let prov = provenanceNote({ workspace, dir, id: readId })
      const anchor = anchorNote({ workspace, dir, id: readId, content: main.value?.content })
      prov = [prov, anchor].filter(Boolean).join('\n')
      const slot = slotsNote({ workspace, dir, id: readId })
      const expiry = expiryOn(config) ? expiryNoteFor({ workspace, dir, id: readId, now: Date.now() }) : ''
      const tree = treeNote({ workspace, dir, id: readId, hidden })
      const extras = [consolidatedNote(main.value?.content), prov, chain, slot, expiry].filter(Boolean).join('\n')
      if (extras.length > 0) said = `${said}\n\n${extras}`
      if (tree) said = `${said}\n${tree}`

      const nb = countParam('neighbors', args.neighbors, { min: 0, max: GRAPH_NEIGHBORS_MAX, def: GRAPH_NEIGHBORS_DEFAULT })
      const link = graphDeepLink(readId)
      const head = `🕸️ 星图聚焦 · ${readId.slice(0, 8)}`
      const linkLine = `**在星图里看：** [打开星图并定位这条记忆](${link})`
      const linkNote = '（点开后在现有「宏记忆 · 星图」面板里聚焦这条记忆；若星图还没索引到它，面板可能提示暂未找到，等下一轮建图后再试。）'
      const parts = [head, said, linkLine, linkNote]
      if (nb.note) parts.push(nb.note)

      if (nb.value > 0) {
        const inspect = await flow.tryCall('nebula_inspect', { id: readId, neighbors: nb.value, fresh: true }, exec, '星图邻居')
        const section = neighborSection(inspect.text)
        const gap = neighborGapNote(section, inspect.def !== undefined, inspect.text)
        if (section) parts.push(section)
        if (gap) parts.push(gap)
      } else if (args.neighbors === 0 || args.neighbors === '0') {
        parts.push('（neighbors=0：这次只给聚焦卡片与星图深链，不列邻居。）')
      }
      return parts.filter(Boolean).join('\n\n')
    },
    presentCall(args) {
      return { card: 'generic', title: cardTitle('星图聚焦', args.id), kind: 'read' }
    },
  }
}
