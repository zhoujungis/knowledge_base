// D1 异步数据访问层（对应本地 node:sqlite 的异步等价物）
// 用法：const db = wrap(c.env.DB)

let fkEnsured = false;
export function wrap(d1) {
  // D1 默认关闭外键，首次使用时开启
  if (!fkEnsured) {
    fkEnsured = true;
    d1.prepare('PRAGMA foreign_keys=ON').run().catch(() => {});
    d1.prepare('PRAGMA journal_mode=WAL').run().catch(() => {});
  }
  return {
    async run(sql, ...params) {
      const r = await d1.prepare(sql).bind(...params).run();
      return r;
    },
    async insert(table, obj) {
      const keys = Object.keys(obj);
      const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
      await d1.prepare(sql).bind(...keys.map(k => obj[k] ?? null)).run();
      return obj;
    },
    async update(table, id, obj, idCol = 'id') {
      const keys = Object.keys(obj);
      if (!keys.length) return;
      const sql = `UPDATE ${table} SET ${keys.map(k => `${k}=?`).join(',')} WHERE ${idCol}=?`;
      await d1.prepare(sql).bind(...keys.map(k => obj[k]), id).run();
    },
    async one(sql, ...params) { return d1.prepare(sql).bind(...params).first(); },
    async all(sql, ...params) { return d1.prepare(sql).bind(...params).all().then(r => r.results); },
    batch(stmts) { return d1.batch(stmts); },
    stmt(sql, ...params) { return d1.prepare(sql).bind(...params); },
    raw: d1,
  };
}

export async function withTx(d1, fn) {
  await d1.prepare('BEGIN').run();
  try { const r = await fn(); await d1.prepare('COMMIT').run(); return r; }
  catch (e) { await d1.prepare('ROLLBACK').run().catch(() => {}); throw e; }
}
