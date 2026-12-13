/**
 * 追加一行文本，并且不让「上一行写到一半」把这一行吃掉。
 *
 * [local-patch 2026-12-13 P66] 以前的每个追加点都是裸的 `appendFileSync(file, line + '\n')`：
 * 进程在写一行的中途被杀（断电、Ctrl+C、OOM），文件末尾就留下半行；下一次追加直接接在
 * 半行后面，`{"a":2` + `{"a":3}\n` 会拼成一条谁也解析不了的坏行——**新写的那条静默消失**，
 * 而读侧只会多记一个「坏行」，看不出是哪笔账没了。
 *
 * 所以追加前先看最后一个字节：不是换行就先补一个换行，把半行单独留在那里（读侧本来就跳过坏行）。
 * 只在文件已存在且末尾不是换行时多读 1 字节，常规路径上不增加额外 IO。
 *
 * @param {string} file
 * @param {string} line 末尾带不带换行都行
 * @param {import('node:fs').WriteFileOptions} [opts]
 * @returns {{ok: boolean, repaired: boolean, error: string}}
 */
import { appendFileSync, closeSync, mkdirSync, openSync, readSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

function tailIsOpenLine(file) {
  try {
    const size = statSync(file).size
    if (size <= 0) return false
    const fd = openSync(file, 'r')
    try {
      const one = Buffer.alloc(1)
      const got = readSync(fd, one, 0, 1, size - 1)
      return got === 1 && one[0] !== 0x0a
    } finally {
      closeSync(fd)
    }
  } catch {
    // 读不出来（权限、目录）就交给 appendFileSync 去报错，不在这里编原因。
    return false
  }
}

export function appendLine(file, line, opts = undefined) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const text = String(line)
    const body = text.endsWith('\n') ? text : `${text}\n`
    const repaired = tailIsOpenLine(file)
    appendFileSync(file, repaired ? `\n${body}` : body, opts)
    return { ok: true, repaired, error: '' }
  } catch (err) {
    return { ok: false, repaired: false, error: String(err?.message ?? err) }
  }
}
