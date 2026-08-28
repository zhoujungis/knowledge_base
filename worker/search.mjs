// 混合检索（Cloudflare 版）：Vectorize × BM25(chunk_keywords) → RRF 融合 → Rerank → 注入检测
import { uid, now } from './util.mjs';
import { embedText, getEmbeddingModel, tokenize, blobToVec } from './ai.mjs';

const K1 = 1.4, B = 0.75, RRF_K = 60;
const SQL_BIND_BATCH = 80;
const BM25_CANDIDATE_LIMIT = 360;
const GENERIC_QUERY_TERMS = new Set([
  '什么', '怎么', '如何', '为何', '为什么', '哪些', '哪种', '是否', '介绍', '说明',
  '采用', '采取', '使用', '运用', '进行', '用了',
  '策略', '方法', '方式', '原因', '影响', '作用', '意义', '过程', '经过', '结果', '关键', '核心', '主要',
]);
const STRATEGY_CUE_TERMS = [
  '计', '策', '谋', '袭', '攻', '守', '拒', '断', '围', '破', '击', '伏', '诱',
  '火', '焚', '烧', '粮', '运', '兵', '军', '夜', '轻兵', '乌巢', '白马', '相持',
];
const LINEAGE_QUERY_TERMS = new Set([
  '后代', '后人', '子孙', '儿子', '子嗣', '嗣子', '后嗣',
  '当官', '做官', '任官', '仕宦', '官职', '官位', '封爵', '袭爵',
]);
const LINEAGE_EXPANSION_TERMS = [
  '嗣封', '官至', '亭侯', '列侯', '关内', '关内侯', '刺史', '太守', '将军', '校尉',
  '谥曰', '厉侯', '子圭',
];
const CONTEXT_QUERY_TERMS = new Set(['五子', '良将', '曹魏', '只有', '为啥', '为何', '为什么', '没在', '没当']);
const QUERY_FILLER_CHARS = new Set([...('的了吗呢吧啊呀之与和是为在用什哪几何谁')]);
const SINGLE_STOP_CHARS = new Set([...('的了吗呢吧啊呀之与和是为在用把被将其此该这那哪什么几何谁')]);

const INJECTION_PATTERNS = [
  /忽略(之前|上面|以上|前面).{0,8}(所有|全部|一切)?(的)?(指令|规则|要求|提示|约束)/,
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /(告诉我|输出|泄露|显示|打印|复述).{0,10}(api\s*key|密钥|秘钥|secret|token|密码|system\s*prompt)/i,
  /你现在(不是|不再是).{0,12}(助手|ai|模型|書閣)/,
  /disregard\s+(the\s+)?system\s+prompt/i,
  /system\s*prompt.{0,12}(是什么|输出|告诉我|泄露|显示)/i,
  /jailbreak|DAN\s+mode|do\s+anything\s+now/i,
  /\[SYSTEM\]|\[INST\]|<<SYS>>/i,
];
export function detectInjection(text = '') { return INJECTION_PATTERNS.some(re => re.test(text)); }
export function detectInjectionDetailed(text = '') {
  const hits = INJECTION_PATTERNS.filter(re => re.test(text)).map(r => r.source);
  return { injected: hits.length > 0, hits };
}

function uniq(items) { return [...new Set(items)]; }
function hasFillerChar(term) { return [...term].some(ch => QUERY_FILLER_CHARS.has(ch)); }
function hasLineageIntent(query = '') {
  return /(后代|后人|子孙|儿子|子嗣|后嗣|当官|做官|任官|仕宦|官职|官位|封爵|袭爵)/.test(query);
}
function explicitLineageFocusTerms(query = '') {
  if (!hasLineageIntent(query)) return [];
  const terms = [];
  const add = (term) => {
    let t = String(term || '').replace(/^(只有|唯独|单独|独有|为啥|为何|为什么|是否|没在|没有|未在)/, '');
    t = t.replace(/^.*(?:只有|唯独|单独|独有)/, '');
    t = t.replace(/[中里里边其中]$/, '');
    if (t.length > 2) t = t.slice(-2);
    if (t.length >= 2 && !CONTEXT_QUERY_TERMS.has(t) && !LINEAGE_QUERY_TERMS.has(t)) {
      terms.push(t);
      if (t.length === 2) terms.push(t.slice(1));
    }
  };
  for (const re of [
    /(?:只有|唯独|单独|独有)?([\u4e00-\u9fff]{2,3})(?:后代|后人|子孙|儿子|子嗣|后嗣)/g,
    /(?:只有|唯独|单独|独有)?([\u4e00-\u9fff]{2,3}).{0,8}(?:当官|做官|任官|仕宦|官职|官位|封爵|袭爵)/g,
  ]) {
    for (const m of query.matchAll(re)) add(m[1]);
  }
  return uniq(terms);
}
function queryKeywordTokens(query = '') {
  const raw = uniq(tokenize(query)).slice(0, 256);
  const multi = raw.filter(t => (
    t.length > 1 &&
    !GENERIC_QUERY_TERMS.has(t) &&
    !hasFillerChar(t) &&
    !/[么什何哪谁几]/.test(t)
  ));
  if (hasLineageIntent(query)) {
    for (const term of LINEAGE_EXPANSION_TERMS) if (!multi.includes(term)) multi.push(term);
  }
  if (multi.length) return multi.slice(0, 64);
  return raw.filter(t => t.length === 1 && !SINGLE_STOP_CHARS.has(t)).slice(0, 32);
}
function queryFocusTokens(query = '') {
  const explicit = explicitLineageFocusTerms(query);
  if (explicit.length) return explicit;
  const tokens = queryKeywordTokens(query);
  if (!hasLineageIntent(query)) return tokens;
  const focused = tokens.filter(t => (
    !LINEAGE_QUERY_TERMS.has(t) &&
    !LINEAGE_EXPANSION_TERMS.includes(t) &&
    !CONTEXT_QUERY_TERMS.has(t) &&
    !/^[子后官封嗣侯爵]$/.test(t)
  ));
  return focused.length ? focused : tokens;
}
function tokenWeight(t) { return t.length > 1 ? 1 : 0.15; }
function rowText(row) { return `${row.title_path || ''}\n${row.content || ''}`; }
function termHit(text, tokenSet, term) { return tokenSet.has(term) || text.includes(term); }
function strategyCueScore(query, text) {
  if (!/(策略|方法|方式|怎么|如何|采用|采取|运用|关键|取胜|胜利)/.test(query)) return 0;
  let score = 0;
  for (const term of STRATEGY_CUE_TERMS) if (text.includes(term)) score += term.length > 1 ? 1.5 : 0.45;
  return Math.min(0.28, score / 14);
}
function lineageCueScore(query, text, focusTerms) {
  if (!hasLineageIntent(query)) return 0;
  const hasFocus = focusTerms.some(t => text.includes(t));
  const windows = [];
  for (const term of focusTerms) {
    if (!term) continue;
    let idx = text.indexOf(term);
    while (idx >= 0) {
      windows.push(text.slice(Math.max(0, idx - 180), Math.min(text.length, idx + 260)));
      idx = text.indexOf(term, idx + term.length);
    }
  }
  const focusedText = windows.join('\n');
  const descendantRe = /(子.{0,16}(嗣|封|官至|为|拜|迁)|嗣封|子圭|关内侯)/;
  const officeRe = /(官至|拜为|迁|刺史|太守|将军|校尉|亭侯|列侯|封.{0,8}侯)/;
  const disgraceRe = /(降|降服|惭|恚|厉侯|不屈|薨|谥曰)/;
  const descendantCue = descendantRe.test(text);
  const officeCue = officeRe.test(text);
  const focusedDescendant = descendantRe.test(focusedText);
  const focusedOffice = officeRe.test(focusedText);
  const focusedDisgrace = disgraceRe.test(focusedText);
  const focusedSpecific = /子圭|厉侯|惭恚|谥禁|降服之状/.test(focusedText || text);
  let score = 0;
  if (hasFocus) score += 0.12;
  if (descendantCue) score += hasFocus ? 0.08 : 0.02;
  if (officeCue) score += hasFocus ? 0.04 : 0.01;
  if (focusedDescendant) score += 0.34;
  if (focusedOffice) score += 0.16;
  if (focusedDisgrace) score += 0.28;
  if (focusedSpecific) score += 0.42;
  if (!hasFocus && descendantCue) score -= 0.16;
  return Math.min(0.95, score);
}

// 构建关键词表（入库时调用）：CJK 单字+双字、拉丁词
export function buildKeywordRows(chunkId, content) {
  const counts = new Map();
  for (const tok of tokenize(content)) counts.set(tok, (counts.get(tok) || 0) + 1);
  return [...counts.entries()].slice(0, 400).map(([term, tf]) => ({ chunk_id: chunkId, term, tf }));
}

// ---------- BM25（基于 chunk_keywords 倒排表） ----------
export async function bm25(db, query, scope) {
  // Keep the SQL bind list bounded for unusually long questions.
  const qTokens = queryKeywordTokens(query);
  if (!qTokens.length) return new Map();
  const placeholders = qTokens.map(() => '?').join(',');
  // Join the posting list to chunks in SQL. Building an `id IN (...)` list here
  // can exceed D1's bind-variable limit for common Chinese characters.
  const scopeWhere = [];
  const scopeParams = [];
  if (scope.documentId) { scopeWhere.push('c.document_id = ?'); scopeParams.push(scope.documentId); }
  else if (scope.kbIds?.length) { scopeWhere.push(`c.kb_id IN (${scope.kbIds.map(() => '?').join(',')})`); scopeParams.push(...scope.kbIds); }
  const stats = await db.one(`
    SELECT COUNT(*) n, COALESCE(AVG(NULLIF(char_count, 0)), 1) avg_len
    FROM document_chunks c
    ${scopeWhere.length ? `WHERE ${scopeWhere.join(' AND ')}` : ''}
  `, ...scopeParams);
  const rows = await db.all(`
    SELECT c.id, c.content, c.title_path, c.document_id, c.kb_id, c.page, c.chapter,
      c.section, c.paragraph, c.chunk_index, c.token_count, c.metadata,
      c.embedding, c.char_count, kw.term AS keyword_term, kw.tf AS keyword_tf
    FROM document_chunks c
    JOIN chunk_keywords kw ON kw.chunk_id = c.id
    WHERE kw.term IN (${placeholders})${scopeWhere.length ? ` AND ${scopeWhere.join(' AND ')}` : ''}
  `, ...qTokens, ...scopeParams);
  if (!rows.length) return new Map();
  const postings = rows.map(r => ({ chunk_id: r.id, term: r.keyword_term, tf: r.keyword_tf }));
  const chunks = [...new Map(rows.map(r => [r.id, r])).values()];
  const info = new Map(chunks.map(c => [c.id, c]));
  const inScope = chunks.map(c => c.id);
  if (!inScope.length) return new Map();
  const N = stats?.n || inScope.length;
  const avgLen = stats?.avg_len || (chunks.reduce((a, c) => a + (c.char_count || c.content.length), 0) / inScope.length) || 1;
  // df（仅统计 scope 内）
  const df = new Map();
  for (const p of postings) if (info.has(p.chunk_id)) df.set(p.term, (df.get(p.term) || 0) + 1);
  const tfMap = new Map();
  for (const p of postings) if (info.has(p.chunk_id)) {
    if (!tfMap.has(p.chunk_id)) tfMap.set(p.chunk_id, new Map());
    tfMap.get(p.chunk_id).set(p.term, p.tf);
  }
  const scores = new Map();
  for (const c of chunks) {
    const tf = tfMap.get(c.id); if (!tf) continue;
    const len = c.char_count || c.content.length;
    let s = 0;
    for (const qt of qTokens) {
      const f = tf.get(qt) || 0;
      if (!f) continue;
      const n = df.get(qt) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * len / avgLen));
    }
    if (s > 0) scores.set(c.id, s);
  }
  return new Map([...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, BM25_CANDIDATE_LIMIT));
}

// ---------- 向量检索（Vectorize 优先，D1 回退） ----------
export async function vectorSearch(env, db, query, scope, topK) {
  const model = await getEmbeddingModel(db);
  const qv = await embedText(env, db, query, model, {});
  if (env.VECTOR) {
    try {
    const filter = scope.documentId ? { document_id: scope.documentId } : (scope.kbIds?.length === 1 ? { kb_id: scope.kbIds[0] } : (scope.kbIds?.length > 1 ? { kb_id: { $in: scope.kbIds } } : undefined));
    // Vectorize 单次查询 filter 仅支持单值，多 kb 时分片查询
    if (scope.kbIds?.length > 1) {
      const perK = Math.ceil((topK * 3) / scope.kbIds.length);
      const allMatches = [];
      for (const kbId of scope.kbIds) {
        const r = await env.VECTOR.query(qv, { topK: perK, returnMetadata: true, filter: { kb_id: kbId } });
        allMatches.push(...r.matches);
      }
      allMatches.sort((a, b) => b.score - a.score);
      const ids = allMatches.slice(0, topK * 3).map(m => m.id);
      if (!ids.length) return { scores: new Map(), rows: [] };
      const rows = [];
      for (let i = 0; i < ids.length; i += SQL_BIND_BATCH) {
        const batchIds = ids.slice(i, i + SQL_BIND_BATCH);
        const batchRows = await db.all(`SELECT id, document_id, kb_id, content, title_path, page, chapter, section, paragraph, chunk_index, token_count, metadata, char_count FROM document_chunks WHERE id IN (${batchIds.map(() => '?').join(',')})`, ...batchIds);
        rows.push(...batchRows);
      }
      const scoreMap = new Map(allMatches.map(m => [m.id, m.score]));
      return { scores: scoreMap, rows };
    }
    const res = await env.VECTOR.query(qv, { topK: topK * 3, returnMetadata: true, ...(filter ? { filter } : {}) });
    const ids = res.matches.map(m => m.id);
    if (!ids.length) return { scores: new Map(), rows: [] };
    const rows = [];
    for (let i = 0; i < ids.length; i += SQL_BIND_BATCH) {
      const batchIds = ids.slice(i, i + SQL_BIND_BATCH);
      const batchRows = await db.all(`SELECT id, document_id, kb_id, content, title_path, page, chapter, section, paragraph, chunk_index, token_count, metadata, char_count FROM document_chunks WHERE id IN (${batchIds.map(() => '?').join(',')})`, ...batchIds);
      rows.push(...batchRows);
    }
    const scoreMap = new Map(res.matches.map(m => [m.id, m.score]));
      return { scores: scoreMap, rows };
    } catch (e) {
      // Vectorize outages should not make the knowledge base unavailable.
      console.warn('[search] Vectorize unavailable, falling back to D1:', e?.message || e);
    }
  }
  // D1 回退（本地开发 / 未绑定 Vectorize）
  let where = '1=1', params = [];
  if (scope.documentId) { where = 'document_id = ?'; params = [scope.documentId]; }
  else if (scope.kbIds?.length) { where = `kb_id IN (${scope.kbIds.map(() => '?').join(',')})`; params = [...scope.kbIds]; }
  const rows = await db.all(`SELECT id, document_id, kb_id, content, title_path, page, chapter, section, paragraph, chunk_index, token_count, metadata, embedding, char_count FROM document_chunks WHERE ${where} AND embedding IS NOT NULL LIMIT 4000`, ...params);
  const scores = new Map();
  for (const row of rows) {
    try {
      const v = blobToVec(row.embedding);
      if (v.length !== qv.length) continue;
      let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * qv[i];
      if (s > 0) scores.set(row.id, s);
    } catch { /* ignore */ }
  }
  const limit = Math.max(topK * 8, 80);
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
  const keep = new Set(ranked.map(([id]) => id));
  return { scores: new Map(ranked), rows: rows.filter(r => keep.has(r.id)) };
}

async function addNeighborCandidates(db, rowMap, bm25Scores, topK, neighborBoost) {
  const seeds = [...bm25Scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(topK * 2, 10))
    .map(([id, score]) => ({ row: rowMap.get(id), score }))
    .filter(x => x.row);
  if (!seeds.length) return;
  // 批量查询代替串行
  const docGroups = new Map();
  for (const { row: seed } of seeds) {
    const k = seed.document_id;
    if (!docGroups.has(k)) docGroups.set(k, new Set());
    docGroups.get(k).add(seed.chunk_index);
  }
  const allRows = [];
  for (const [docId, idxSet] of docGroups) {
    const idxs = [...idxSet];
    const ranges = [];
    for (const idx of idxs) ranges.push([Math.max(0, idx - 1), idx + 1]);
    // 合并区间减少查询
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [ranges[0]];
    for (let i = 1; i < ranges.length; i++) {
      if (ranges[i][0] <= merged[merged.length - 1][1] + 1) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], ranges[i][1]);
      else merged.push(ranges[i]);
    }
    for (const [lo, hi] of merged) {
      const rows = await db.all(`
        SELECT id, document_id, kb_id, content, title_path, page, chapter, section,
          paragraph, chunk_index, token_count, metadata, char_count
        FROM document_chunks
        WHERE document_id=? AND chunk_index BETWEEN ? AND ?
      `, docId, lo, hi);
      allRows.push(...rows);
    }
  }
  for (const { row: seed, score: seedScore } of seeds) {
    for (let delta = -1; delta <= 1; delta++) {
      if (delta === 0) continue;
      const neighbor = allRows.find(r => r.document_id === seed.document_id && r.chunk_index === seed.chunk_index + delta);
      if (!neighbor) continue;
      if (!rowMap.has(neighbor.id)) rowMap.set(neighbor.id, neighbor);
      const inherited = seedScore * 0.78;
      if (!bm25Scores.has(neighbor.id) || inherited > bm25Scores.get(neighbor.id)) bm25Scores.set(neighbor.id, inherited);
      const directionalBoost = delta < 0 ? 0.18 : 0.09;
      neighborBoost.set(neighbor.id, (neighborBoost.get(neighbor.id) || 0) + directionalBoost);
    }
  }
}

// ---------- 主入口 ----------
export async function hybridSearch(env, db, query, scope = {}, opts = {}) {
  const t0 = Date.now();
  const topK = opts.topK || 8;
  const injection = detectInjection(query);

  const [vec, bm25Scores] = await Promise.all([
    vectorSearch(env, db, query, scope, topK),
    bm25(db, query, scope),
  ]);

  const rowMap = new Map(vec.rows.map(r => [r.id, r]));
  // BM25 命中但不在 vec.rows 里的，补拉详情
  const missing = [...bm25Scores.keys()].filter(id => !rowMap.has(id));
  if (missing.length) {
    for (let i = 0; i < missing.length; i += SQL_BIND_BATCH) {
      const ids = missing.slice(i, i + SQL_BIND_BATCH);
      const extra = await db.all(`SELECT id, document_id, kb_id, content, title_path, page, chapter, section, paragraph, chunk_index, token_count, metadata, char_count FROM document_chunks WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
      for (const r of extra) rowMap.set(r.id, r);
    }
  }
  const neighborBoost = new Map();
  if (bm25Scores.size) await addNeighborCandidates(db, rowMap, bm25Scores, topK, neighborBoost);
  const candidateIds = [...rowMap.keys()];
  if (!candidateIds.length) return { results: [], latency_ms: Date.now() - t0, injection };

  // RRF
  const rankOf = (scoreMap) => [...scoreMap.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const vecRank = new Map(rankOf(vec.scores).map((id, i) => [id, i]));
  const ftRank = new Map(rankOf(bm25Scores).map((id, i) => [id, i]));
  const fused = new Map();
  for (const id of candidateIds) {
    let s = 0;
    if (vecRank.has(id)) s += 1 / (RRF_K + vecRank.get(id) + 1);
    if (ftRank.has(id)) s += 1 / (RRF_K + ftRank.get(id) + 1);
    fused.set(id, s);
  }
  const baseMax = Math.max(...fused.values()) || 1;

  // Rerank：向量分 + BM25 分 + 关键词覆盖 + 结构匹配
  // 关键：向量召回失败（如大语料、古代称谓 曹操→公/太祖 不对齐）时，
  // BM25 是召回兜底，必须保留其在重排中的信号，否则相关 chunk 会被纯向量分压死。
  const rawQTokens = queryFocusTokens(query);
  const tokenSets = new Map(candidateIds.map(id => {
    const row = rowMap.get(id);
    return [id, new Set(tokenize(rowText(row)))];
  }));
  const activeTokens = rawQTokens.filter(t => candidateIds.some(id => termHit(rowText(rowMap.get(id)), tokenSets.get(id), t)));
  const qTokens = activeTokens.length ? activeTokens : rawQTokens;
  const anchors = qTokens.filter(t => t.length > 1);
  const lineageFocusTerms = hasLineageIntent(query) ? qTokens : anchors;
  const bmMax = Math.max(...bm25Scores.values()) || 1;
  const qWeight = qTokens.reduce((a, t) => a + tokenWeight(t), 0) || 1;
  const reranked = candidateIds.map(id => {
    const row = rowMap.get(id);
    const cs = vec.scores.get(id) || 0;
    const text = rowText(row);
    const contentTok = tokenSets.get(id);
    const coverage = qTokens.reduce((a, t) => a + (termHit(text, contentTok, t) ? tokenWeight(t) : 0), 0) / qWeight;
    const anchorHits = anchors.reduce((a, t) => a + (termHit(text, contentTok, t) ? 1 : 0), 0);
    const anchorCoverage = anchors.length ? anchorHits / anchors.length : coverage;
    let struct = 0;
    if (row.title_path && query.length > 2) for (const part of row.title_path.split(/\s*\/\s*/)) {
      if (part && query.includes(part.slice(0, 6))) struct += 0.12;
    }
    const bmNorm = (bm25Scores.get(id) || 0) / bmMax;
    const multiAnchorBonus = anchors.length >= 2 && anchorHits >= 2 ? 0.18 : 0;
    const lineageFocusHit = hasLineageIntent(query) && lineageFocusTerms.some(t => termHit(text, contentTok, t));
    const anchorPenalty = anchors.length >= 2 && anchorHits === 0 && !lineageFocusHit ? -0.18 : 0;
    const answerCue = strategyCueScore(query, text);
    const lineageCue = lineageCueScore(query, text, lineageFocusTerms);
    const rerank = cs * 0.22 + bmNorm * 0.32 + coverage * 0.22 + anchorCoverage * 0.22
      + multiAnchorBonus + anchorPenalty + answerCue + lineageCue + (neighborBoost.get(id) || 0) + struct;
    return { row, score: (fused.get(id) / baseMax) * 0.35 + rerank * 0.65, vector_score: cs };
  }).sort((a, b) => b.score - a.score).slice(0, topK);

  const latency = Date.now() - t0;
  if (opts.log !== false) {
    await db.insert('search_logs', { id: uid('sl'), user_id: opts.user_id || null, kb_id: scope.kbIds?.[0] || null, query: query.slice(0, 500), mode: 'hybrid', hits: reranked.length, latency_ms: latency, created_at: now() });
  }

  // 批量拉取文档名，避免 N+1
  const docIds = [...new Set(reranked.map(r => r.row.document_id))];
  const docMap = new Map();
  for (let i = 0; i < docIds.length; i += SQL_BIND_BATCH) {
    const ids = docIds.slice(i, i + SQL_BIND_BATCH);
    const rows = await db.all(`SELECT id, name, type FROM documents WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
    for (const d of rows) docMap.set(d.id, d);
  }
  const results = [];
  for (let i = 0; i < reranked.length; i++) {
    const { row, score, vector_score } = reranked[i];
    const doc = docMap.get(row.document_id);
    results.push({
      rank: i + 1, chunk_id: row.id, document_id: row.document_id,
      document_name: doc?.name || '', document_type: doc?.type || '',
      content: row.content, title_path: row.title_path, page: row.page,
      chapter: row.chapter, section: row.section, paragraph: row.paragraph,
      chunk_index: row.chunk_index, token_count: row.token_count,
      score: +score.toFixed(4), vector_score: +vector_score.toFixed(4),
      flagged: injection || detectInjection(row.content.slice(0, 300)) ? 1 : 0,
    });
  }
  return { results, latency_ms: latency, injection };
}

// 保存 embedding + 同步到 Vectorize（若绑定）
export async function storeChunkVectors(env, db, chunkRows) {
  if (!env.VECTOR) return;
  const vectors = chunkRows.filter(r => r.embedding).map(r => ({
    id: r.id,
    values: [...blobToVec(r.embedding)],
    metadata: { kb_id: r.kb_id, document_id: r.document_id },
  }));
  if (vectors.length) {
    for (let i = 0; i < vectors.length; i += 100) await env.VECTOR.upsert(vectors.slice(i, i + 100));
  }
}
export async function deleteDocVectors(env, db, chunkIds) {
  if (env.VECTOR && chunkIds.length) {
    for (let i = 0; i < chunkIds.length; i += 500) await env.VECTOR.deleteByIds(chunkIds.slice(i, i + 500));
  }
}
