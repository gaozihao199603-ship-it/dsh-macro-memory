import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { root } from './_root.mjs'

let pass = 0
const fails = []
const ok = (cond, name, extra = '') => {
  if (cond) { pass += 1; console.log('PASS ' + name) }
  else { fails.push(name); console.log('FAIL ' + name + (extra ? ' ' + extra : '')) }
}
const LEVELS = ['soul', 'user', 'project', 'fact', 'lesson', 'topic', 'rules']
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const mkDb = (file, { levels = true, rows = 1, marker = '', big = 0 } = {}) => {
  const db = new DatabaseSync(file)
  // [local-patch 2026-12-13 P127] 夹具要能被 snapshot 的 readShape 读（status/updated_at 是它 SELECT 的列）。
  if (levels) for (const t of LEVELS) db.exec(`CREATE TABLE ${t} (id TEXT PRIMARY KEY, title TEXT, content TEXT, created_at INTEGER, updated_at INTEGER, status TEXT, project TEXT)`)
  else db.exec('CREATE TABLE x (id TEXT PRIMARY KEY, blob BLOB)')
  if (levels) for (let i = 0; i < rows; i += 1) db.prepare('INSERT INTO fact (id, content, created_at, updated_at, status) VALUES (?,?,?,?,?)').run(`row-${i}-aaaaaa`, marker + ' 第 ' + i, 1, 1, 'active')
  if (big > 0) {
    const blob = Buffer.alloc(big, 7)
    if (levels) db.prepare('UPDATE fact SET content = ? WHERE id = ?').run(marker, `row-0-aaaaaa`)
    db.prepare(levels ? 'INSERT INTO fact (id, content, created_at, updated_at, status) VALUES (?,?,?,?,?)' : 'INSERT INTO x VALUES (?,?)').run('big-000001', levels ? blob.toString('base64') : blob, ...(levels ? [1, 1, 'active'] : []))
  }
  db.close()
}

const box = mkdtempSync(join(tmpdir(), 'probe-restore-'))
const ws = join(box, 'ws')
const meow = join(ws, '.dsh-meow')
const backups = join(box, 'backups')
mkdirSync(meow, { recursive: true })
const live = join(meow, 'memory.db')
mkDb(live, { marker: 'LIVE', big: 1100000 })
const liveHash = hash(live)
const run = (args, env = {}) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [join(root, 'tools', 'restore-live-db.mjs'), '--workspace', ws, ...args], { encoding: 'utf8', env: { ...process.env, DSH_BACKUP: backups, DSH_LIVE_PROCESS: 'dsh-absent-probe', ...env }, stdio: ['ignore', 'pipe', 'pipe'] }) }
  } catch (err) {
    return { code: err.status ?? 1, out: String(err.stdout ?? '') + String(err.stderr ?? '') }
  }
}

const good = join(box, 'good.db')
mkDb(good, { marker: 'SRC', big: 1100000 })
const foreign = join(box, 'foreign.db')
mkDb(foreign, { levels: false, big: 1200000 })
const emptyDb = join(box, 'empty.db')
{
  const db = new DatabaseSync(emptyDb)
  for (const t of LEVELS) db.exec(`CREATE TABLE ${t} (id TEXT PRIMARY KEY, content TEXT, created_at INTEGER)`)
  db.exec('CREATE TABLE padding (id TEXT PRIMARY KEY, blob BLOB)')
  db.prepare('INSERT INTO padding VALUES (?,?)').run('pad-000001', Buffer.alloc(1100000, 3))
  db.close()
}

const r1 = run(['--source', live])
ok(r1.code === 1 && r1.out.includes('源库就是活库本身') && hash(live) === liveHash, 'R1 源库指到活库本身：当场拦住，活库一个字节都没动', r1.out.split('\n')[0])

const r2 = run(['--dry-run', '--source', good])
ok(r2.code === 0 && hash(live) === liveHash && !existsSync(backups), 'R2 dry-run 不写盘、不建备份目录', String(r2.code))

const r3 = run(['--source', foreign])
ok(r3.code === 1 && /不像这个插件的记忆库/.test(r3.out) && hash(live) === liveHash, 'R3 源库缺七层表：覆盖之前就拒绝，活库没动', r3.out.split('\n').slice(-1)[0])

const r4 = run(['--source', emptyDb])
ok(r4.code === 1 && r4.out.includes('空壳库') && hash(live) === liveHash, 'R4 源库七层全空：拒绝拿它覆盖', r4.out.split('\n').slice(-1)[0])

const r5 = run(['--source', good], { DSH_LIVE_PROCESS: 'node' })
ok(r5.code === 1 && r5.out.includes('DSH 还在跑') && hash(live) === liveHash, 'R5 宿主进程还在：拒绝覆盖', r5.out.split('\n').slice(-1)[0])

const beforeR6 = hash(live)
const r6 = run(['--source', good])
ok(r6.code === 0 && hash(live) !== liveHash && r6.out.includes('与源库一致'), 'R6 好源库：覆盖成功并核对大小', r6.out.split('\n').slice(-3).join(' | '))
const dirs = existsSync(backups) ? readdirSync(backups).filter((d) => d.endsWith('-before-restore-live')) : []
const backed = dirs.length === 1 && existsSync(join(backups, dirs[0], 'memory.db')) && hash(join(backups, dirs[0], 'memory.db')) === beforeR6
ok(backed, 'R6b 覆盖前那份活库已原样备份', JSON.stringify(dirs))

// ── P127 方案里那行命令必须带 --workspace，脚本也该在缺它时拦下 ────────────────
const bin = (args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [join(root, 'bin', 'macro-memory.mjs'), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  } catch (err) {
    return { code: err.status ?? 1, out: String(err.stdout ?? '') + String(err.stderr ?? '') }
  }
}
const saveOut = bin(['snapshot', 'now', '--cwd', ws]).out
const stampName = (saveOut.match(/memory-\d{8}-\d{6}\.db/) ?? [''])[0]
const planOut = bin(['snapshot', 'restore', stampName, '--cwd', ws]).out
const hint = planOut.split('\n').find((one) => one.includes('restore-live-db.mjs')) ?? ''
ok(
  hint.includes(`--workspace "${ws}"`),
  'R7 还原方案给的命令带 --workspace（照抄才会盖到正在看的这个工作区）',
  hint.trim(),
)
const noWs = (() => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [join(root, 'tools', 'restore-live-db.mjs'), '--source', good, '--dry-run'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
  } catch (err) {
    return { code: err.status ?? 1, out: String(err.stdout ?? '') + String(err.stderr ?? '') }
  }
})()
ok(
  noWs.code === 1 && noWs.out.includes('--workspace'),
  'R7b 只给 --source 不给 --workspace：当场拦下，不许默认盖到仓库根',
  noWs.out.split('\n').slice(-1)[0],
)

for (const d of [box]) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
console.log(fails.length === 0 ? 'ALL PASS' : 'FAILURES: ' + fails.length)
if (fails.length !== 0) process.exitCode = 1
