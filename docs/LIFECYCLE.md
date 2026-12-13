# 记忆的生命周期时间语义

一行的「时间」不只有一个。这一页把三种时间与状态的分工写死，判据在
`tools/probe-lifecycle-times.mjs`；改这几条之前先让它红，再改代码。

## 三种时间

| 字段 | 写在哪里 | 谁写 | 语义 |
| --- | --- | --- | --- |
| `created_at` | 七层表每行 | 写入那一刻（`INSERT`） | 这条记忆第一次进库的时刻。之后任何改动都不再动它。 |
| `updated_at` | 七层表每行 | `INSERT` 时等于写入时刻；`memory_update` 每次成功改动推到 `Date.now()` | 最后一次**内容级**改动的时刻。`memory_update` 只写提醒、只改状态也算一次改动。 |
| `expires_at` | 旁表 `memory_expiry` | `memory_update(expiresHint=…)` | 到期提醒的时刻。它**不进**七层表，不改 `status`，也不改上面两个时间。 |

## 封存（dream）只把 `updated_at` 往前推

dream 收尾时会把本窗口条目盖上「窗口最后对话时间 T」：

```sql
UPDATE <level> SET updated_at = MAX(updated_at, ?) WHERE id = ?
```

`MAX` 是契约的一部分：封存发生在对话之后，如果这期间已经有人 `memory_update`
把时间推到了 T 之后，封存不许把它拉回去。反过来，T 比现有时间晚时，
`updated_at` 会跟到 T——这正是「最后改动时刻」的定义。

## 状态与时间不是一回事

- `status` 只有 `active` / `stale` / `archived` 三种。`stale` 表示「有后继、留着历史」，
  `archived` 表示「作废/被证伪」。两者都由写入方显式设置，**不会**因为时间流逝自动发生。
- 到期提醒到期也不改 `status`：自动注入那边只是把快到期/已过期的条目排到前面并加一句提示
  （`vendor/meow-memory/lib/index.js` 的注入段），当事人仍然看得见、检索得到。
- `restore:1` 回退换回上一版正文，会推 `updated_at`，但 `created_at` 保持写入时刻——
  「这条什么时候进库的」不因回退而改变。

## 历史数据

v0.7.0 之前的 `dream_at` 列已并入 `updated_at`：
`UPDATE <level> SET updated_at = MAX(COALESCE(updated_at,0), COALESCE(dream_at,0)) WHERE dream_at IS NOT NULL`
（`vendor/meow-memory/lib/index.js:742`）。迁移只补不删，旧行的时间不会因此变早。
