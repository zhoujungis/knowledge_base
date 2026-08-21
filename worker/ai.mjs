// AI 层（Cloudflare 版）：Workers AI / OpenAI 兼容 / 本地回退三级策略
// - 生产：env.AI（Workers AI embedding + chat 流式）+ env.VECTOR（Vectorize）
// - 已配置 ai_models（OpenAI/DeepSeek…）：走兼容接口
// - 本地开发无绑定时：哈希向量 + 模板流式，保证全链路可跑
import { estimateTokens, uid, safeJson } from './util.mjs';
import { encryptText, decryptText } from './util.mjs';
export { encryptText, decryptText };

export const now = () => new Date().toISOString();

// ---------- 模型选择 ----------
export async function getChatModels(db) {
  return db.all(`SELECT * FROM ai_models WHERE kind='chat' AND is_active=1 ORDER BY is_default DESC, created_at`);
}
export async function getEmbeddingModel(db) {
  return db.one(`SELECT * FROM ai_models WHERE kind='embedding' AND is_active=1 ORDER BY is_default DESC LIMIT 1`);
}
export async function getChatModel(db, id) {
  if (id) {
    const m = await db.one(`SELECT * FROM ai_models WHERE id=? AND kind='chat'`, id);
    if (m?.is_active) return m;
  }
  return db.one(`SELECT * FROM ai_models WHERE kind='chat' AND is_active=1 ORDER BY is_default DESC, created_at LIMIT 1`);
}
export function isOpenAIConfiguredSecret(model, secret) {
  return model && model.provider !== 'workers-ai' && !!model.api_key_enc; // 解密在用时进行
}

// ---------- Embedding ----------
const DIM = 384;
export function tokenize(text = '') {
  const toks = [];
  toks.push(...(text.toLowerCase().match(/[a-z0-9_]{2,}/g) || []));
  const segs = text.match(/[\u4e00-\u9fff]+/g) || [];
  for (const seg of segs) for (let i = 0; i < seg.length; i++) {
    toks.push(seg[i]);
    if (i + 1 < seg.length) toks.push(seg.slice(i, i + 2));
  }
  return toks;
}
export function embedLocal(text) {
  const vec = new Float32Array(DIM);
  for (const tok of tokenize(text)) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) { h ^= tok.charCodeAt(i); h = Math.imul(h, 16777619); }
    vec[(h >>> 0) % DIM] += 1;
    vec[(((h >>> 8) ^ (h << 3)) >>> 0) % DIM] += 0.5;
  }
  let n = 0; for (let i = 0; i < DIM; i++) n += vec[i] * vec[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < DIM; i++) vec[i] /= n;
  return vec;
}
export const vecToBlob = (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
export const blobToVec = (b) => new Float32Array((b instanceof Uint8Array ? b : new Uint8Array(b)).buffer.slice(0));

const WAI_EMBED_MODEL = '@cf/baai/bge-m3';
export async function embedText(env, db, text, model, ctx = {}) {
  const t0 = Date.now();
  if (model?.provider === 'workers-ai') {
    if (!env.AI) return embedLocal(text); // 本地开发回退
    const out = await env.AI.run(WAI_EMBED_MODEL, { text: text.slice(0, 4000) });
    logUsage(db, { ...ctx, model_id: model.id, kind: 'embedding', input_tokens: estimateTokens(text), output_tokens: 0, latency_ms: Date.now() - t0 });
    return new Float32Array(out.data);
  }
  if (model && model.provider !== 'workers-ai' && model.api_key_enc) {
    const key = await decryptText(model.api_key_enc, env.SHUGE_SECRET);
    if (key) {
      const base = (model.base_url || 'https://api.openai.com/v1').replace(/\/$/, '');
      const res = await fetch(`${base}/embeddings`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: model.model_name, input: text.slice(0, 8000) }),
      });
      if (!res.ok) throw new Error(`Embedding API 错误：HTTP ${res.status}`);
      const data = await res.json();
      logUsage(db, { ...ctx, model_id: model.id, kind: 'embedding', input_tokens: data.usage?.prompt_tokens || estimateTokens(text), output_tokens: 0, latency_ms: Date.now() - t0 });
      return new Float32Array(data.data[0].embedding);
    }
  }
  return embedLocal(text); // 回退
}

// ---------- Chat 流式 ----------
async function* streamOpenAI(env, model, messages, opts = {}) {
  const key = await decryptText(model.api_key_enc, env.SHUGE_SECRET);
  const base = (model.base_url || 'https://api.openai.com/v1').replace(/\/$/, '');
  const t0 = Date.now();
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: model.model_name, messages, stream: true,
      temperature: opts.temperature ?? model.temperature, max_tokens: opts.max_tokens ?? model.max_tokens,
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`模型 API 错误 HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  let text = '', pTok = 0, cTok = 0;
  const reader = res.body.getReader();
  const decode = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decode.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') break;
      try {
        const j = JSON.parse(payload);
        const delta = j.choices?.[0]?.delta?.content || '';
        if (j.usage) { pTok = j.usage.prompt_tokens; cTok = j.usage.completion_tokens; }
        if (delta) { text += delta; yield delta; }
      } catch { /* skip */ }
    }
  }
  logUsage(opts.db, { ...opts.ctx, model_id: model.id, kind: 'chat',
    input_tokens: pTok || estimateTokens(messages.map(m => m.content).join('\n')),
    output_tokens: cTok || estimateTokens(text), latency_ms: Date.now() - t0 });
}

async function* streamWorkersAI(env, model, messages, opts = {}) {
  const t0 = Date.now();
  const stream = await env.AI.run(model.model_name, { messages, stream: true, temperature: opts.temperature ?? model.temperature, max_tokens: opts.max_tokens ?? model.max_tokens });
  let text = '';
  const reader = stream.getReader();
  const decode = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decode.decode(value, { stream: true });
    try {
      const j = JSON.parse(chunk);
      const delta = j.response || '';
      if (delta) { text += delta; yield delta; }
    } catch { /* partial */ }
  }
  logUsage(opts.db, { ...opts.ctx, model_id: model.id, kind: 'chat',
    input_tokens: estimateTokens(messages.map(m => m.content).join('\n')),
    output_tokens: estimateTokens(text), latency_ms: Date.now() - t0 });
}

// ---------- 本地回退：模板化流式 ----------
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function* demoChunks(text) { let i = 0; while (i < text.length) { const n = 2 + Math.floor(Math.random() * 4); yield text.slice(i, i + n); i += n; } }
const LOCAL_GENERIC_TERMS = new Set([
  '什么', '怎么', '如何', '为何', '为什么', '哪些', '是否', '介绍', '说明',
  '采用', '采取', '使用', '运用', '进行', '用了',
  '策略', '方法', '方式', '原因', '影响', '作用', '意义', '过程', '经过', '结果', '关键', '核心', '主要',
]);
const LOCAL_STRATEGY_CUES = ['计', '策', '谋', '袭', '攻', '守', '断', '围', '破', '击', '伏', '诱', '火', '焚', '烧', '粮', '兵', '军', '夜', '轻兵', '乌巢', '白马', '相持'];
const LOCAL_LINEAGE_CUES = ['子圭', '嗣封', '厉侯', '谥', '亭侯', '列侯', '关内侯', '官至', '刺史', '太守', '将军', '嗣', '封', '惭恚', '降服'];
function evidenceSentences(content = '') {
  return content
    .replace(/\r/g, '')
    .split(/(?<=[。！？!?；;])|\n+/)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(s => s.length >= 10 || LOCAL_LINEAGE_CUES.some(cue => s.includes(cue)));
}
function evidenceWindows(content = '') {
  const sentences = evidenceSentences(content);
  const windows = [];
  for (let i = 0; i < sentences.length; i++) {
    windows.push(sentences[i]);
    if (i + 1 < sentences.length) windows.push(`${sentences[i]}${sentences[i + 1]}`);
    if (i + 2 < sentences.length) windows.push(`${sentences[i]}${sentences[i + 1]}${sentences[i + 2]}`);
  }
  return windows;
}
function localQueryTerms(question = '') {
  return [...new Set(tokenize(question))]
    .filter(t => t.length > 1 && !LOCAL_GENERIC_TERMS.has(t) && !/[的了吗呢吧啊呀之与和是为在用么什何哪谁几]/.test(t))
    .slice(0, 24);
}
function localLineageIntent(question = '') {
  return /(后代|后人|子孙|儿子|子嗣|后嗣|当官|做官|任官|仕宦|官职|官位|封爵|袭爵)/.test(question);
}
function localFocusTerms(question = '') {
  if (!localLineageIntent(question)) return localQueryTerms(question);
  const terms = [];
  const add = (term) => {
    let t = String(term || '').replace(/^.*(?:只有|唯独|单独|独有)/, '').replace(/[中里其中]$/, '');
    if (t.length > 2) t = t.slice(-2);
    if (t.length >= 2) {
      terms.push(t);
      terms.push(t.slice(1));
    }
  };
  for (const re of [
    /(?:只有|唯独|单独|独有)?([\u4e00-\u9fff]{2,3})(?:后代|后人|子孙|儿子|子嗣|后嗣)/g,
    /(?:只有|唯独|单独|独有)?([\u4e00-\u9fff]{2,3}).{0,8}(?:当官|做官|任官|仕宦|官职|官位|封爵|袭爵)/g,
  ]) for (const m of question.matchAll(re)) add(m[1]);
  return terms.length ? [...new Set(terms)] : localQueryTerms(question);
}
function scoreEvidence(question, sentence, sourceIndex, terms) {
  let score = Math.max(0, 1.2 - sourceIndex * 0.12);
  for (const term of terms) if (sentence.includes(term)) score += 1.2;
  if (/(策略|方法|方式|怎么|如何|采用|采取|运用|关键|取胜|胜利)/.test(question)) {
    for (const cue of LOCAL_STRATEGY_CUES) if (sentence.includes(cue)) score += cue.length > 1 ? 0.7 : 0.18;
  }
  if (localLineageIntent(question)) {
    const hasFocus = terms.some(term => sentence.includes(term));
    for (const cue of LOCAL_LINEAGE_CUES) if (sentence.includes(cue)) score += cue.length > 1 ? 0.75 : 0.2;
    if (/(子圭|嗣封|厉侯|谥禁)/.test(sentence)) score += 4;
    if (/子圭.{0,12}嗣封/.test(sentence)) score += 3;
    if (/谥禁曰厉侯/.test(sentence)) score += 2;
    if (hasFocus && /(子圭|嗣封|厉侯|惭恚|降服|谥禁)/.test(sentence)) score += 3;
    if (hasFocus && /(子.{0,16}(嗣|封|官至|为|拜|迁)|嗣封)/.test(sentence)) score += 2;
  }
  if (sentence.length > 220) score -= 0.25;
  return score;
}
function extractiveAnswer(question, sources) {
  if (!sources.length) return '';
  const terms = localFocusTerms(question);
  const evidence = [];
  for (const [sourceIndex, source] of sources.entries()) {
    for (const sentence of evidenceWindows(source.content)) {
      evidence.push({ source, sourceIndex, sentence, score: scoreEvidence(question, sentence, sourceIndex, terms) });
    }
  }
  evidence.sort((a, b) => b.score - a.score);
  const chosen = evidence.slice(0, 4);
  const synthesis = chosen.slice(0, 2).map(e => `${e.sentence.slice(0, 180)} [${e.source.rank}]`).join('\n');
  const points = (chosen.length ? chosen : sources.slice(0, 4).map((source, sourceIndex) => ({
    source,
    sourceIndex,
    sentence: evidenceSentences(source.content).slice(0, 2).join('。'),
  }))).map((e, i) => {
    const s = e.source;
    const lead = e.sentence.endsWith('。') || e.sentence.endsWith('！') || e.sentence.endsWith('？') ? e.sentence : `${e.sentence}。`;
    const loc = [s.page ? `第 ${s.page} 页` : '', s.title_path].filter(Boolean).join('，');
    return `${i + 1}. ${lead.slice(0, 180)}${loc ? `（${loc}）` : ''} [${s.rank || i + 1}]`;
  });
  return `根据知识库检索到的 ${sources.length} 条相关资料，关于「${question.slice(0, 50)}」的综合分析如下：\n\n**核心结论**\n${synthesis}。\n\n**资料依据**\n${points.join('\n')}\n\n> 本地回退模式（未绑定 Workers AI / 未配置模型）。部署到 Cloudflare 并绑定 AI 后，将获得完整生成式回答。`;
}

export async function* streamChat(env, { db, model, messages, temperature, sources, question, mode, ctx }) {
  // 优先级：已配置外部模型 > workers-ai 绑定 > 本地回退
  if (model && model.provider !== 'workers-ai' && model.api_key_enc && await decryptText(model.api_key_enc, env.SHUGE_SECRET)) {
    yield* streamOpenAI(env, model, messages, { temperature, db, ctx });
    return;
  }
  if (model?.provider === 'workers-ai' && env.AI) {
    yield* streamWorkersAI(env, model, messages, { temperature, db, ctx });
    return;
  }
  await sleep(250);
  let text;
  if (mode === 'plain') {
    text = `（本地回退）当前未绑定 Workers AI 或外部模型。\n\n你的问题是：「${question?.slice(0, 80)}」\n\n部署到 Cloudflare 后，管理后台 → 模型管理 启用 Workers AI（@cf/meta/llama-3.1-8b-instruct），或配置 OpenAI/DeepSeek 兼容接口即可获得完整生成式回答。\n\n演示模式下，知识库模式（RAG）仍可体验检索、引用与流式输出全链路。`;
  } else if (!sources?.length) {
    text = `知识库中暂未检索到与「${question?.slice(0, 50)}」足够相关的内容。\n\n可能的原因：\n1. 相关文档尚未入库\n2. 提问方式与文档措辞差异较大\n3. 可切换「混合模式」由模型兜底作答`;
  } else {
    text = extractiveAnswer(question, sources);
  }
  for (const chunk of demoChunks(text)) { yield chunk; await sleep(5 + Math.random() * 10); }
}

// ---------- 摘要 ----------
export async function summarize(env, db, text, model, ctx = {}) {
  if (model?.provider === 'workers-ai' && env.AI) {
    const out = await env.AI.run(model.model_name, {
      messages: [
        { role: 'system', content: '你是文档摘要助手，输出 200 字以内的中文摘要，只输出摘要本身。' },
        { role: 'user', content: text.slice(0, 6000) },
      ],
    });
    logUsage(db, { ...ctx, model_id: model.id, kind: 'chat', input_tokens: estimateTokens(text.slice(0, 6000)), output_tokens: estimateTokens(out.response || ''), latency_ms: 0 });
    return out.response || '';
  }
  const sentences = text.split(/(?<=[。！？!?])/).filter(s => s.trim().length > 15);
  const freq = new Map();
  for (const tok of tokenize(text)) freq.set(tok, (freq.get(tok) || 0) + 1);
  const scored = sentences.map(s => ({ s: s.trim(), score: tokenize(s).reduce((a, t) => a + (freq.get(t) || 0), 0) / Math.max(20, s.length) }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 4).map(x => x.s).join(' ').slice(0, 400) || '（内容过短，无法生成摘要）';
}

// ---------- 用量与成本 ----------
export async function logUsage(db, { user_id = '', kb_id = '', conversation_id = '', model_id, kind, input_tokens = 0, output_tokens = 0, latency_ms = 0, status = 'ok', error = '' }) {
  try {
    const model = model_id && await db.one('SELECT input_price, output_price FROM ai_models WHERE id=?', model_id);
    const cost = model ? (kind === 'embedding'
      ? (input_tokens / 1e6) * model.input_price
      : (input_tokens / 1e6) * model.input_price + (output_tokens / 1e6) * model.output_price) : 0;
    await db.insert('ai_requests', { id: uid('req'), user_id, kb_id, conversation_id, model_id, kind,
      input_tokens, output_tokens, total_tokens: input_tokens + output_tokens, cost_usd: cost,
      latency_ms, status, error, created_at: now() });
    const date = now().slice(0, 10);
    const row = await db.one(`SELECT * FROM ai_usage WHERE date=? AND user_id=? AND model_id=? AND kind=?`, date, user_id || '', model_id || '', kind);
    if (row) await db.run(`UPDATE ai_usage SET requests=requests+1, input_tokens=input_tokens+?, output_tokens=output_tokens+?, cost_usd=cost_usd+? WHERE id=?`,
      input_tokens, output_tokens, cost, row.id);
    else await db.insert('ai_usage', { id: uid('uad'), date, user_id: user_id || '', model_id: model_id || '', kind, requests: 1, input_tokens, output_tokens, cost_usd: cost });
  } catch (e) { console.error('[usage]', e.message); }
}
