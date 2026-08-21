// 文档处理流水线（Cloudflare Queue 消费者）
// Upload → R2 → Queue → Parse → Clean → Structure → Chunk → Embed → Vectorize → Index
import { uid, now, estimateTokens, safeJson } from './util.mjs';
import { parseFile, parseUrl } from './parsers.mjs';
import { smartChunk } from './chunker.mjs';
import { embedText, getEmbeddingModel, getChatModel, vecToBlob } from './ai.mjs';
import { buildKeywordRows, storeChunkVectors } from './search.mjs';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function logTask(db, taskId, level, message) {
  await db.insert('document_task_logs', { id: uid('tl'), task_id: taskId, level, message, created_at: now() });
}

// Queue 消费者入口：batch.messages[i].body = { documentId }
export async function processQueue(env, db, batch) {
  for (const message of batch.messages) {
    const { documentId } = message.body || {};
    if (!documentId) continue;
    try {
      await runPipeline(env, db, documentId);
      message.ack();
    } catch (e) {
      console.error(`[pipeline] ${documentId} failed:`, e.message);
      message.retry({ delaySeconds: 5 });
    }
  }
}

export async function runPipeline(env, db, documentId) {
  const doc = await db.one('SELECT * FROM documents WHERE id=?', documentId);
  if (!doc) return;
  // 找到对应任务（最新一条 pending/running）
  let task = await db.one(`SELECT * FROM document_tasks WHERE document_id=? AND status IN ('pending','running') ORDER BY created_at DESC LIMIT 1`, documentId);
  if (!task) {
    await db.insert('document_tasks', { id: uid('task'), document_id: documentId, queue_msg_id: '', type: 'ingest', status: 'pending', stage: '排队中', progress: 0, attempts: 0, max_attempts: 3, error: '', created_at: now() });
    task = await db.one(`SELECT * FROM document_tasks WHERE document_id=? ORDER BY created_at DESC LIMIT 1`, documentId);
  }
  const taskId = task.id;
  const attempts = task.attempts + 1;
  await db.update('document_tasks', taskId, { status: 'running', started_at: now(), attempts });
  await db.update('documents', doc.id, { status: 'processing', error: '', updated_at: now() });
  await logTask(db, taskId, 'info', `开始处理「${doc.name}」（来源：${doc.source}）`);

  try {
    // 1. 读取原始内容
    await db.update('document_tasks', taskId, { stage: '正在读取', progress: 5 });
    let parsed;
    if (doc.source === 'file') {
      const obj = await env.BUCKET.get(doc.storage_key);
      if (!obj) throw new Error('原始文件丢失，请重新上传');
      const buf = new Uint8Array(await obj.arrayBuffer());
      parsed = await parseFile(buf, doc.type, doc.name);
    } else {
      parsed = await parseUrl(doc.source_url);
      if (doc.name === doc.source_url) await db.update('documents', doc.id, { name: (parsed.name || doc.name).slice(0, 120) });
    }
    await logTask(db, taskId, 'info', `解析完成：${parsed.text.length} 字符，${parsed.pageCount || 0} 页/节`);

    // 2. 清洗
    await db.update('document_tasks', taskId, { stage: '正在清洗', progress: 22 });
    const text = parsed.text.replace(/[\u200b\u200c\u200d\ufeff]/g, '').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < 10) throw new Error('抽取到的正文内容过少，无法建立索引');

    // 3. 结构检测 + 分块
    await db.update('document_tasks', taskId, { stage: '正在检测结构', progress: 30 });
    const chatModel = await getChatModel(db);
    const chunks = smartChunk(text, { chunkSize: chatModel?.chunk_size || 400, chunkOverlap: chatModel?.chunk_overlap ?? 60 });
    if (!chunks.length) throw new Error('分块失败：内容为空');
    await logTask(db, taskId, 'info', `结构检测完成，切分为 ${chunks.length} 个 Chunk`);
    await db.update('document_tasks', taskId, { stage: '正在分块入库', progress: 42 });

    // 清理旧向量 + 旧块
    const oldChunkIds = (await db.all('SELECT id FROM document_chunks WHERE document_id=?', doc.id)).map(x => x.id);
    const { deleteDocVectors } = await import('./search.mjs');
    await deleteDocVectors(env, db, oldChunkIds);
    await db.run('DELETE FROM chunk_keywords WHERE chunk_id IN (SELECT id FROM document_chunks WHERE document_id=?)', doc.id);
    await db.run('DELETE FROM document_chunks WHERE document_id=?', doc.id);

    // 4. 向量化 + 关键词索引
    await db.update('document_tasks', taskId, { stage: '正在生成向量', progress: 50 });
    const embedModel = await getEmbeddingModel(db);
    const chunkRows = [];
    const kwInserts = [];
    let done = 0;
    for (const ch of chunks) {
      const id = uid('c');
      const vec = await embedText(env, db, `${ch.title_path}\n${ch.content}`.slice(0, 4000), embedModel, { user_id: doc.user_id, kb_id: doc.kb_id });
      chunkRows.push({ id, embedding: vecToBlob(vec), kb_id: doc.kb_id, document_id: doc.id });
      kwInserts.push(...buildKeywordRows(id, `${ch.title_path} ${ch.content}`));
      await db.insert('document_chunks', {
        id, document_id: doc.id, kb_id: doc.kb_id, chunk_index: ch.chunk_index,
        content: ch.content, title_path: ch.title_path, page: ch.page, chapter: ch.chapter,
        section: ch.section, paragraph: ch.paragraph, token_count: ch.token_count, char_count: ch.char_count,
        metadata: JSON.stringify(ch.metadata), embedding: vecToBlob(vec), created_at: now(),
      });
      done++;
      if (done % 3 === 0 || done === chunks.length) await db.update('document_tasks', taskId, { progress: 50 + Math.round((done / chunks.length) * 40) });
    }
    // 关键词批量插入
    for (let i = 0; i < kwInserts.length; i += 100) {
      const batch = kwInserts.slice(i, i + 100);
      await db.batch(batch.map((kw) => db.stmt(
        'INSERT OR IGNORE INTO chunk_keywords (chunk_id, term, tf) VALUES (?,?,?)',
        kw.chunk_id,
        kw.term,
        kw.tf,
      )));
    }
    await logTask(db, taskId, 'info', `向量化完成：${chunkRows.length} 条 Embedding + ${kwInserts.length} 个关键词`);
    // 同步 Vectorize
    await storeChunkVectors(env, db, chunkRows);

    // 5. 完成
    await db.update('document_tasks', taskId, { stage: '正在建立索引', progress: 93 });
    const stats = await db.one('SELECT COALESCE(SUM(token_count),0) s FROM document_chunks WHERE document_id=?', doc.id);
    await db.update('documents', doc.id, {
      status: 'completed', error: '', text_length: text.length, chunk_count: chunks.length,
      page_count: parsed.pageCount || 0, completed_at: now(), updated_at: now(),
      meta: JSON.stringify({ ...safeJson(doc.meta), doc_title: parsed.meta?.title || '' }),
    });
    await db.update('document_tasks', taskId, { status: 'completed', stage: '完成', progress: 100, finished_at: now(), error: '' });
    await logTask(db, taskId, 'info', `处理完成：${chunks.length} chunks / ${stats.s} tokens`);
  } catch (e) {
    await logTask(db, taskId, 'error', e.message);
    if (attempts >= task.max_attempts) {
      await db.update('document_tasks', taskId, { status: 'failed', error: e.message, stage: '失败' });
      await db.update('documents', doc.id, { status: 'failed', error: e.message, updated_at: now() });
    } else {
      await db.update('document_tasks', taskId, { status: 'pending', error: e.message, stage: '等待重试', progress: 0 });
      throw e; // 让 Queue 重试
    }
  }
}
