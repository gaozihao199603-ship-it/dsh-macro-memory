/**
 * 单写者服务 `serve`（PLAN 第 6 节 / P1-1 / U7 / U9）。
 *
 * 三件事只有它能做：唯一的写连接、唯一跑 dream 的、唯一打快照的。
 * 其余进程要么直连（没服务时），要么把活交给它（有服务时）——两个写者同时开
 * 一个库，是这类插件唯一真会丢数据的坏，别的都能修。
 *
 * 传输：默认 TCP `127.0.0.1:0`（随机端口），非 Windows 额外挂一条 UDS
 * （`<dataDir>/serve.sock`）；端点信息写进 `<dataDir>/serve.json`，客户端按它探测。
 * 鉴权：一次性随机 token 写进 `serve.json`（0600），请求头 `Bearer`。
 *
 * 崩溃语义（U9）：
 *   agent 死    → 只是连接断了，服务与库都不受影响
 *   服务死      → 客户端探不通 → 写落 `pending.jsonl` → 回执写明「没写进库」
 *   服务回来    → 客户端下次调用先补交（按 requestId 去重，重发不会写两遍）
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { DEDUP_WINDOW, PENDING_FILE, pendingCount, readServeInfo, removeServeInfo, request, writeServeInfo, serveFilePath } from './client.js'
import { createMacroEngine, resolveDataDir, CORE_NAME } from './engine.js'
import { readJsonl } from '../macro/store.js'
import { appendLine } from './jsonl.js'
// 平台判断只有 platform.js 一个入口（probe-platform P8 会盯着这条）：这里不许自己去问宿主平台
import { isWindows, platformName, udsMaxPathBytes } from '../macro/platform.js'

const VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

// [local-patch 2026-12-17 P511] 启动前的「有没有活着的 serve」检查与写 serve.json 之间
// 原来没有互斥：两个进程同时起会都查到「没有」，然后各自成为写者。用 serve.json.lock
// 把整个启动段串起来，后来者拿到锁时先看到前一个写好的发现文件，就会按原规则拒绝。
// 等待用 setTimeout 让出事件循环（同进程并发调用也能推进）；超时直接报错，不加锁硬起。
const STARTUP_LOCK_WAIT_MS = 15000
const STARTUP_LOCK_STALE_MS = 30000

async function acquireServeStartupLock(dataDir) {
  const lock = `${serveFilePath(dataDir)}.lock`
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  const token = `${process.pid}:${Date.now().toString(36)}:${crypto.randomBytes(6).toString('hex')}`
  const started = Date.now()
  for (;;) {
    let fd = -1
    try {
      fd = fs.openSync(lock, 'wx')
      try {
        fs.writeFileSync(fd, token, 'utf8')
      } catch (err) {
        try { fs.closeSync(fd) } catch {}
        fd = -1
        try { fs.rmSync(lock, { force: true }) } catch {}
        throw err
      }
      try { fs.closeSync(fd) } catch {}
      return { lock, token }
    } catch (err) {
      if (fd >= 0) {
        try { fs.closeSync(fd) } catch {}
      }
      if (!err || err.code !== 'EEXIST') throw err
    }
    let stale = false
    let heldToken = ''
    try {
      stale = Date.now() - fs.statSync(lock).mtimeMs > STARTUP_LOCK_STALE_MS
      if (stale) heldToken = fs.readFileSync(lock, 'utf8')
      if (stale && startupLockOwnerAlive(lock)) stale = false
    } catch {}
    if (stale) {
      try {
        if (heldToken && fs.readFileSync(lock, 'utf8') === heldToken) fs.rmSync(lock, { force: true })
      } catch {}
      continue
    }
    if (Date.now() - started > STARTUP_LOCK_WAIT_MS) {
      throw new Error(`另一个 serve 正在启动（启动锁 ${lock} 等了 ${Math.round(STARTUP_LOCK_WAIT_MS / 1000)} 秒还没空），这次没有启动，稍后重试。`)
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

// [local-patch 2026-12-18 P534] 锁龄只说明它等了多久，不能证明进程已死。活跃 PID 的锁
// 即使超龄也不回收；读不到归属或无权发信号时按活跃处理，宁可等待超时也不制造双写者。
function startupLockOwnerAlive(lock) {
  let token = ''
  try {
    token = fs.readFileSync(lock, 'utf8').trim()
  } catch {
    return true
  }
  const m = /^(\d+):/.exec(token)
  if (!m) return true
  const pid = Number(m[1])
  if (!Number.isSafeInteger(pid) || pid <= 0) return true
  if (pid === process.pid) return true
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code !== 'ESRCH'
  }
}

function releaseServeStartupLock(held) {
  if (!held) return
  try {
    if (fs.readFileSync(held.lock, 'utf8') === held.token) fs.rmSync(held.lock, { force: true })
  } catch {}
}

function jsonRes(res, status, obj) {
  const body = `${JSON.stringify(obj)}\n`
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

// [local-patch 2026-12-13 P40] 幂等账只活在一个进程里，重启就忘：客户端补交时会带原
// requestId 重发，服务端认不出，于是「其实已经写进去了」的那一笔再写一遍。这里把
// requestId 落一行到数据目录（只记 id/工具/成败，不记回执正文——回执里可能有别人的
// 记忆正文），重启时读回来，补交才真的不会写两遍。
const IDEM_FILE = 'serve-requests.jsonl'
function idemFilePath(dataDir) {
  return path.join(dataDir, IDEM_FILE)
}
function readIdem(dataDir) {
  const out = []
  // 逐行解析只留 store.js 一处（verify 的「存储: 逐行解析只有一份」盯着这条）。
  for (const item of readJsonl(idemFilePath(dataDir))) {
    if (typeof item?.id === 'string' && item.id.length > 0) out.push(item)
  }
  return out.slice(-DEDUP_WINDOW)
}
// P531：幂等键必须绑定调用内容。键序不同仍算同一笔，换身份、工具、目录或参数则拒绝重放。
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  const out = JSON.stringify(value)
  return out === undefined ? 'null' : out
}
function callFingerprint(agent, tool, cwd, args) {
  return crypto.createHash('sha256').update(canonicalJson([agent, tool, cwd, args])).digest('hex')
}
// [local-patch 2026-12-13 P56] 重启后补交命中幂等账时，盘上只有成败、没有回执正文。
// 早先这里回 `text: ''`：客户端拿到 200 + ok，看见的却是一片空白，既不知道写没写、
// 也不知道写了什么。现在按「已知的事实」拼一句，绝不编造 id 或正文。
function replayText(tool, ok, refused, at) {
  const name = typeof tool === 'string' && tool !== '' ? tool : '这次写'
  const when = Number(at) > 0 ? new Date(Number(at)).toLocaleString('zh-CN', { hour12: false }) : '上次运行'
  if (refused === true) {
    return `（补交：这笔 ${name} 上次是被拒的（原因没有留底）。服务端按 requestId 去重，直接给了同一个结论，没有再试一次。）`
  }
  if (ok === false) {
    return `（补交：这笔 ${name} 上次没有写成（原因没有留底）。服务端按 requestId 去重，没有再试一次。）`
  }
  return `（补交：这笔 ${name} 在 ${when} 之前就已经写进库了；服务端按 requestId 去重，没有写第二遍。当时那份回执没有留底——要确认写了什么，用 memory_search 查一眼。）`
}
function appendIdem(dataDir, record) {
  const r = appendLine(idemFilePath(dataDir), JSON.stringify(record), { mode: 0o600 })
  return r?.ok === true ? { ok: true, error: '' } : { ok: false, error: String(r?.error ?? '写不进去') }
}
function compactIdem(dataDir, memo) {
  const tmp = `${idemFilePath(dataDir)}.${process.pid}.tmp`
  const lines = []
  for (const [id, payload] of memo) lines.push(JSON.stringify({ id, tool: payload.tool, ok: payload.ok === true, refused: payload.refused === true, at: Date.now(), ...(payload.fingerprint ? { fingerprint: payload.fingerprint } : {}) }))
  try {
    fs.writeFileSync(tmp, lines.length > 0 ? `${lines.join('\n')}\n` : '', { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(tmp, idemFilePath(dataDir))
  } catch {
    try {
      fs.rmSync(tmp, { force: true })
    } catch {}
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > 8 * 1024 * 1024) {
        reject(new Error('请求体超过 8 MB'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim().length === 0) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch (err) {
        reject(new Error(`请求体不是 JSON：${err.message}`))
      }
    })
    req.on('error', reject)
  })
}

/**
 * 起一个服务。
 * @param {object} opts 同 `createMacroEngine`，外加 `port` / `host` / `defaultCwd` / `quiet`
 * @returns {Promise<{url:string, token:string, pid:number, info:object, stats:Function, close:Function, server:object}>}
 */
async function startServeUnlocked(opts = {}) {
  const dataDir = resolveDataDir({ dir: opts.dataDir })
  // [local-patch 2026-12-13 P36] 单写者是这套东西的前提，但原来起服务前不看发现文件：
  // 连着敲两次 `macro-memory serve`（或者上一条 Ctrl-C 丢了）就是两份 serve 各开一个
  // 写连接，正是本文件开头说的「唯一真会丢数据的坏」。这里先探一次：上一个 serve 还
  // 应得动 /health 就拒绝，要接管必须显式 --force（它可能只是没退干净）。
  // publish=false 的是临时服务（ui 借来用），不参与这条闸。
  if (opts.publish !== false && opts.force !== true) {
    const live = readServeInfo(dataDir)
    if (live) {
      let alive = false
      try {
        const res = await request(live, 'GET', '/health', undefined, { timeout: 800 })
        alive = res.status === 200 && res.json?.ok === true
      } catch {
        alive = false
      }
      if (alive) {
        throw new Error(
          `这个数据目录已经有一个 serve 在跑（pid ${live.pid}，${live.url || live.socketPath}）：同一份库不能有两个写者，这次没有启动。先停掉它（Ctrl-C 或结束 pid ${live.pid}），确知那是残留再带 --force 重试。`,
        )
      }
    }
  }
  const token = crypto.randomBytes(24).toString('hex')
  const startedAt = Date.now()
  const engine = await createMacroEngine({ ...opts, dataDir, serve: 'off' })
  const defaultCwd = path.resolve(opts.defaultCwd ?? opts.cwd ?? process.cwd())

  // FIFO 队列：一条一个短事务。用 promise 链串行化，前一条失败不影响后一条。
  let tail = Promise.resolve()
  let queued = 0
  let maxQueue = 0
  function enqueue(job) {
    queued += 1
    if (queued > maxQueue) maxQueue = queued
    const run = tail.then(job, job)
    tail = run.then(
      () => {},
      () => {},
    )
    return run.finally(() => {
      queued -= 1
    })
  }

  const counts = { calls: 0, writes: 0, dedup: 0, failed: 0, attaches: 0 }
  const memo = new Map() // requestId -> 回执（去重窗口；启动时从 IDEM_FILE 读回，见 P40）
  for (const item of readIdem(dataDir)) {
    memo.set(item.id, {
      ok: item.ok === true,
      tool: item.tool ?? '',
      text: replayText(item.tool, item.ok === true, item.refused === true, item.at),
      value: null,
      refused: item.refused === true,
      deduped: true,
      replayed: true,
      fingerprint: typeof item.fingerprint === 'string' ? item.fingerprint : '',
    })
  }
  let idemLines = memo.size
  const agents = new Map() // agent 名 -> {first, last, n}
  const listeners = new Set() // SSE

  function remember(id, payload, fingerprint) {
    memo.set(id, { ...payload, fingerprint })
    const saved = appendIdem(dataDir, { id, tool: payload?.tool ?? '', ok: payload?.ok === true, refused: payload?.refused === true, at: Date.now(), fingerprint })
    if (saved.ok) idemLines += 1
    if (memo.size > DEDUP_WINDOW) {
      const first = memo.keys().next().value
      if (first !== undefined) memo.delete(first)
    }
    // 追加账只增不减会一直长：过了两倍窗口就按内存里的窗口重写一次（不记正文）。
    if (idemLines > DEDUP_WINDOW * 2) {
      compactIdem(dataDir, memo)
      idemLines = memo.size
    }
    return saved
  }

  function noteAgent(agent) {
    const key = typeof agent === 'string' && agent.length > 0 ? agent : 'anonymous'
    const row = agents.get(key) ?? { first: Date.now(), last: 0, n: 0 }
    row.last = Date.now()
    row.n += 1
    agents.set(key, row)
    return key
  }

  function cachedReply(requestId, fingerprint, tool) {
    if (!requestId) return null
    const hit = memo.get(requestId)
    if (!hit) return null
    if (hit.fingerprint === fingerprint) {
      counts.dedup += 1
      const reply = { ...hit }
      delete reply.fingerprint
      return { ...reply, deduped: true }
    }
    return {
      ok: false,
      conflict: true,
      refused: true,
      tool,
      text: '这次没有执行：这个 requestId 已经绑定另一笔调用（身份、工具、目录或参数不同），没有返回它的回执。请换一个新的 requestId。',
      value: null,
      error: 'requestId 已被另一笔不同的调用占用',
    }
  }

  function broadcast(event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of listeners) {
      try {
        res.write(frame)
      } catch {
        listeners.delete(res)
      }
    }
  }

  function stats() {
    return {
      name: CORE_NAME,
      version: VERSION,
      pid: process.pid,
      url,
      dataDir,
      defaultCwd,
      startedAt,
      uptimeMs: Date.now() - startedAt,
      ...counts,
      queue: queued,
      maxQueue,
      dedupWindow: memo.size,
      pending: pendingCount(dataDir),
      agents: [...agents.entries()].map(([agent, row]) => ({ agent, n: row.n, first: row.first, last: row.last })),
    }
  }

  /** `/call` 与 `/write` 共用：写走队列，读也走队列（保证「读到刚写完的」）。 */
  async function handleCall(body) {
    const tool = typeof body.tool === 'string' && body.tool.length > 0 ? body.tool : 'memory_remember'
    const args = body.args && typeof body.args === 'object' ? body.args : {}
    const cwd = typeof body.cwd === 'string' && body.cwd.length > 0 ? path.resolve(body.cwd) : defaultCwd
    const agent = noteAgent(body.agent)
    const requestId = typeof body.requestId === 'string' ? body.requestId : ''
    const fingerprint = callFingerprint(agent, tool, cwd, args)
    const early = cachedReply(requestId, fingerprint, tool)
    if (early) return early
    const payload = await enqueue(async () => {
      const hit = cachedReply(requestId, fingerprint, tool)
      if (hit) return hit
      counts.calls += 1
      let out
      try {
        const result = await engine.call(tool, args, {
          cwd,
          agentId: agent,
          sessionId: body.session,
          noServe: true,
        })
        if (String(tool).startsWith('memory_') && (tool === 'memory_remember' || tool === 'memory_update' || tool === 'memory_link')) {
          counts.writes += 1
        }
        out = {
          ok: true,
          tool,
          text: result.text ?? '',
          value: result.value ?? null,
          refused: result.refused === true,
        }
      } catch (err) {
        counts.failed += 1
        out = { ok: false, tool, text: `服务里执行失败：${err?.message ?? err}`, value: null, error: String(err?.message ?? err) }
      }
      if (requestId.length > 0) {
        const saved = remember(requestId, out, fingerprint)
        if (!saved.ok) {
          out.idemSaved = false
          out.text = `${out.text ? `${out.text}\n\n` : ''}⚠️ 幂等账这次没落盘（${saved.error || '写不进去'}）：这次结果只在服务内存里，服务重启后同一请求再补交可能会重复执行一次。`
        }
      }
      return out
    })
    if (payload.deduped !== true && payload.conflict !== true) broadcast('call', { tool, agent, at: Date.now(), ok: payload.ok })
    return payload
  }

  // 常量时间比较：`!==` 会按第一个不同的字节提前返回，持 token 面不该泄露前缀
  const tokenDigest = crypto.createHash('sha256').update(String(token)).digest()
  const sameToken = (givenText) => {
    const d = crypto.createHash('sha256').update(String(givenText)).digest()
    return d.length === tokenDigest.length && crypto.timingSafeEqual(d, tokenDigest)
  }
  // 跨站拦截：浏览器发起时一定带 Origin，只放行同源（Host 一致）；命令行客户端不带 Origin，照旧走 token
  const originOk = (req) => {
    const origin = req.headers.origin
    if (typeof origin !== 'string' || origin.length === 0) return true
    try {
      const u = new URL(origin)
      return u.host === String(req.headers.host ?? '')
    } catch {
      return false
    }
  }

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0]
    const query = new URLSearchParams((req.url ?? '').split('?')[1] ?? '')
    const given = String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')
    if (!originOk(req)) return jsonRes(res, 403, { ok: false, error: '跨站请求被拦（Origin 与本机服务不同源）' })
    if (!sameToken(given)) return jsonRes(res, 401, { ok: false, error: 'token 不对（看 serve.json 里的 token）' })

    try {
      if (req.method === 'GET' && urlPath === '/stats') return jsonRes(res, 200, stats())

      if (req.method === 'GET' && urlPath === '/events') {
        // 每条连接都挂一个 15s 定时器：不设上限时，一个循环建连就能把服务拖住
        if (listeners.size >= 64) return jsonRes(res, 503, { ok: false, error: 'SSE 订阅已满（64 条），先关掉不用的面板' })
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        res.write(`event: hello\ndata: ${JSON.stringify({ pid: process.pid, at: Date.now() })}\n\n`)
        listeners.add(res)
        const beat = setInterval(() => {
          try {
            res.write(`: ping ${Date.now()}\n\n`)
          } catch {
            clearInterval(beat)
            listeners.delete(res)
          }
        }, 15000)
        req.on('close', () => {
          clearInterval(beat)
          listeners.delete(res)
        })
        return undefined
      }

      if (req.method === 'POST' && (urlPath === '/call' || urlPath === '/write')) {
        const body = await readJson(req)
        const out = await handleCall(body)
        return jsonRes(res, 200, out)
      }

      if (req.method === 'GET' && urlPath === '/search') {
        const out = await handleCall({
          tool: 'memory_search',
          args: { query: query.get('q') ?? '', ...(query.get('k') ? { k: Number(query.get('k')) } : {}), ...(query.get('mode') ? { mode: query.get('mode') } : {}) },
          cwd: query.get('cwd') ?? undefined,
          agent: query.get('agent') ?? 'http',
        })
        return jsonRes(res, 200, out)
      }

      if (req.method === 'GET' && urlPath === '/read') {
        const out = await handleCall({ tool: 'memory_read', args: { id: query.get('id') ?? '' }, cwd: query.get('cwd') ?? undefined, agent: query.get('agent') ?? 'http' })
        return jsonRes(res, 200, out)
      }

      // 管理界面（PLAN §10 / P2-1）要的两块数据：分布账与 L0 注入预览。
      // 都**不直连库**：UI 走这两个端点，serve 才是库的主人；只读，不建库不建表。
      if (req.method === 'GET' && urlPath === '/census') {
        const cwdArg = query.get('cwd') ?? opts.cwd ?? process.cwd()
        try {
          return jsonRes(res, 200, { ok: true, ...engine.census(cwdArg) })
        } catch (err) {
          return jsonRes(res, 500, { ok: false, error: String(err?.message ?? err) })
        }
      }

      if (req.method === 'GET' && urlPath === '/inject') {
        const raw = query.get('maxChars')
        const maxChars = raw !== null && Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : undefined
        const text = engine.injection({ ...(maxChars === undefined ? {} : { maxChars }) })
        return jsonRes(res, 200, { ok: true, text, chars: String(text ?? '').length })
      }

      if (req.method === 'POST' && urlPath === '/attach') {
        const body = await readJson(req)
        counts.attaches += 1
        const agent = noteAgent(body.agent)
        return jsonRes(res, 200, { ok: true, mode: 'shared', agent, pid: process.pid, url, startedAt, defaultCwd })
      }

      if (req.method === 'POST' && urlPath === '/detach') {
        const body = await readJson(req)
        const agent = typeof body.agent === 'string' ? body.agent : ''
        if (body.shutdown === true) {
          jsonRes(res, 200, { ok: true, shutdown: true })
          setImmediate(() => {
            void close('detach-shutdown')
          })
          return undefined
        }
        return jsonRes(res, 200, { ok: true, mode: 'shared', detached: agent })
      }

      if (req.method === 'GET' && urlPath === '/health') return jsonRes(res, 200, { ok: true })

      return jsonRes(res, 404, { ok: false, error: `没有这个端点 ${req.method} ${urlPath}` })
    } catch (err) {
      counts.failed += 1
      return jsonRes(res, 500, { ok: false, error: String(err?.message ?? err) })
    }
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    const port = Number.isInteger(opts.port) ? opts.port : 0
    const host = typeof opts.host === 'string' && opts.host.length > 0 ? opts.host : '127.0.0.1'
    server.listen(port, host, () => resolve())
  })
  const addr = server.address()
  const url = `http://${typeof opts.host === 'string' && opts.host.length > 0 ? opts.host : '127.0.0.1'}:${addr && typeof addr === 'object' ? addr.port : 0}`

  let socketPath = ''
  let socketSkipped = ''
  if (!isWindows()) {
    // UDS 是 Unix 上的首选（不用端口、不用防火墙），TCP 那条留着当后备。
    // sun_path 有字节上限（macOS 104 / Linux 108），超了 listen() 直接失败；
    // 所以先量再建，量不过就只留 TCP，并把原因写进 serve.json，排障时不用猜。
    const candidateSock = path.join(dataDir, 'serve.sock')
    if (Buffer.byteLength(candidateSock, 'utf8') >= udsMaxPathBytes()) {
      socketSkipped = 'too-long'
    } else {
      try {
        const uds = http.createServer(server.listeners('request')[0])
        fs.rmSync(candidateSock, { force: true })
        await new Promise((resolve, reject) => {
          uds.once('error', reject)
          uds.listen(candidateSock, () => resolve())
        })
        // 只有本用户能连：token 之外再加一层文件权限
        try {
          fs.chmodSync(candidateSock, 0o600)
        } catch {
          // 文件系统不支持 chmod（例如某些挂载盘）时不算失败
        }
        // 绑上了不等于绑对了：同一个路径上可能蹲着**另一个实例**的 socket（12-11 CI 上
        // 就是这样——UDS 回 401「token 不对」，同一份发现文件走 TCP 回 200）。发布之前
        // 先用自家令牌探一次：探不到自己的服务就把这条路撤掉、只留 TCP，发现文件里写的
        // 路必须是能走通的路。不删 socket 文件——那可能是别人的，关掉我们自己那只就够。
        const mine = await new Promise((resolve) => {
          const probe = http.request(
            { socketPath: candidateSock, path: '/stats', method: 'GET', headers: { authorization: `Bearer ${token}` }, timeout: 1000 },
            (res) => {
              res.resume()
              resolve(res.statusCode === 200)
            },
          )
          probe.on('error', () => resolve(false))
          probe.on('timeout', () => {
            probe.destroy()
            resolve(false)
          })
          probe.end()
        })
        if (!mine) {
          try {
            uds.close()
          } catch {
            // 连关都关不掉也只是少一条路，TCP 那条照旧
          }
          socketPath = ''
          socketSkipped = 'verify-failed'
        } else {
          server.uds = uds
          socketPath = candidateSock
        }
      } catch {
        socketPath = ''
        socketSkipped = 'listen-failed'
      }
    }
  }

  const info = {
    name: CORE_NAME,
    version: VERSION,
    pid: process.pid,
    url,
    ...(socketPath ? { socketPath } : {}),
    ...(socketSkipped ? { socketSkipped } : {}),
    token,
    dataDir,
    defaultCwd,
    startedAt,
    platform: platformName(),
    host: os.hostname(),
    file: serveFilePath(dataDir),
  }
  // publish=false：只在本进程里当服务用，**不写发现文件**——管理界面（`macro-memory ui`）
  // 借不到现成服务时会临时起一个，它没有资格把别人的 `serve.json` 换成自己的。
  const publish = opts.publish !== false
  writeServeInfo(dataDir, info, { publish })

  let closed = false
  async function close(reason = 'manual') {
    if (closed) return { reason, already: true }
    closed = true
    for (const res of listeners) {
      try {
        res.end()
      } catch {
        // 已经断了
      }
    }
    listeners.clear()
    await new Promise((resolve) => server.close(() => resolve()))
    if (server.uds) {
      await new Promise((resolve) => {
        server.uds.close(() => resolve())
        // 长连接（SSE / keep-alive）不会因为 close() 自己断，得显式踢掉
        server.uds.closeIdleConnections?.()
        server.uds.closeAllConnections?.()
      })
    }
    if (socketPath) fs.rmSync(socketPath, { force: true })
    await tail.catch(() => {})
    const removed = removeServeInfo(dataDir, token)
    try {
      await engine.close()
    } catch {
      // 关引擎失败不影响「服务已停」这个事实
    }
    return { reason, removed, stats: stats() }
  }

  return { url, token, pid: process.pid, info, stats, close, server, dataDir, engine }
}

/** 对外入口：先拿启动锁，把「查旧服务 → 绑定 → 写发现文件」做成一个串行段。 */
export async function startServe(opts = {}) {
  // 临时服务（publish=false）不写发现文件，也不参与单写者占位，沿用原行为。
  if (opts.publish === false) return startServeUnlocked(opts)
  const dataDir = resolveDataDir({ dir: opts.dataDir })
  const held = await acquireServeStartupLock(dataDir)
  try {
    return await startServeUnlocked(opts)
  } finally {
    releaseServeStartupLock(held)
  }
}

/** 便捷读口：从 `serve.json` 里拿 token 后打一条 `/stats`。 */
export async function serveStats(dataDir) {
  const info = readServeInfo(dataDir)
  if (!info) return { mode: 'standalone', reason: 'no-serve-json', pending: pendingCount(dataDir), file: serveFilePath(dataDir), pendingFile: path.join(dataDir, PENDING_FILE) }
  const { request, discover } = await import('./client.js')
  const found = await discover(dataDir)
  if (found.mode !== 'shared') {
    return { mode: 'stale', reason: found.reason, info: { pid: info.pid, url: info.url, startedAt: info.startedAt }, pending: pendingCount(dataDir), file: serveFilePath(dataDir) }
  }
  const res = await request(info, 'GET', '/stats', undefined, { timeout: 2000 })
  return { mode: 'shared', stats: res.json, pending: pendingCount(dataDir), file: serveFilePath(dataDir) }
}
