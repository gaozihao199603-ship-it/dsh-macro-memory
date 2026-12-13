/**
 * [local-patch 2026-12-13 P107] 库被写坏（不是 SQLite / 页损坏）时的判定与话术只留一份。
 *
 * P101 在工具面、P102 在星图面板、P104 在注入面各写过一遍同一个正则；CLI 的
 * export / import / remember 仍然把 node:sqlite 的原文与整段调用栈甩给用户。收成
 * 一处之后，工具面、面板、注入面与 CLI 说的是同一句话，改口径也只改这里。
 */
const DB_BROKEN_RE = /file is not a database|SQLITE_NOTADB|database disk image is malformed/i

/** 这个异常是不是「库文件打不开」。 */
export function isDbBrokenError(err) {
  return DB_BROKEN_RE.test(String(err?.message ?? err))
}

/** 统一的恢复话术；dbPath 为空时不硬塞路径。 */
export function dbBrokenHelp(dbPath, msg) {
  const where = typeof dbPath === 'string' && dbPath !== '' ? '（' + dbPath + '）' : ''
  return (
    '这个工作区的记忆库打不开' + where + '——报错是「' + String(msg ?? '') + '」。\n\n' +
    '这不是「没有记忆」，也不是工具或命令坏了：库文件被写坏、或根本不是 SQLite，继续调下去一条也读不到、一条也写不进。\n' +
    '先别在这个文件上写。用最近一份备份恢复（node tools/restore-live-db.mjs 会先备份现库再覆盖；备份在 D:\\备份 下），恢复后重试。' +
    '想先确认现状可以跑 node tools/doctor.mjs。'
  )
}
