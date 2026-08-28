// 智能 Chunking：标题 → 章节 → 段落 → 句子 的层级切分（带重叠与结构元数据）
import { estimateTokens } from './util.mjs';

const H_RE = /^(#{1,6})\s+(.+)$/;
const CN_H_RE = /^(第[一二三四五六七八九十百千0-9]+[章回卷篇部])\s*(.*)$/;
const SEC_H_RE = /^(\d+(?:\.\d+){0,3})[、.．]?\s+(\S.*)$/;
const PAGE_RE = /^\u000c(\d+)$/;

function splitSentences(s) {
  const parts = s.split(/(?<=[。！？!?；;…])/);
  const out = [];
  for (let p of parts) { p = p.trim(); if (p) out.push(p); }
  return out.length ? out : [s];
}

// 将过长的纯文本按句子切
function splitParagraph(text, maxChars) {
  if (text.length <= maxChars) return [text];
  const parts = [];
  let buf = '';
  for (const sent of splitSentences(text)) {
    if ((buf + sent).length > maxChars && buf) { parts.push(buf.trim()); buf = sent; }
    else buf += sent;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

/**
 * @param text 全文（可含 \u000c{n} 页标记）
 * @param opts { chunkSize, chunkOverlap } 单位已改为 token（向后兼容字符），自动按 token 预算切分
 */
export function smartChunk(text, opts = {}) {
  const rawSize = opts.chunkSize || 400;
  // 兼容旧配置（400 字符 ≈ 280 token），新配置按 token
  const targetTokens = rawSize > 100 ? Math.round(rawSize * 0.75) : Math.max(80, rawSize);
  const targetChars = Math.round(targetTokens * 1.6);
  const rawOverlap = opts.chunkOverlap ?? 60;
  const overlapTokens = rawOverlap > 30 ? Math.round(rawOverlap * 0.75) : Math.max(0, rawOverlap);
  const target = Math.max(120, targetChars);
  const overlap = Math.max(0, Math.min(Math.round(overlapTokens * 1.6), Math.floor(target / 2)));
  const chunks = [];
  let page = 0, chapter = '', section = '', subsection = '';
  let docTitle = '';

  const lines = text.split(/\n/);
  // 先按标题分块
  const blocks = []; // { level, title, body, page }
  let cur = { level: 0, title: '', body: [], page: 0 };
  for (const line of lines) {
    const pm = line.match(PAGE_RE);
    if (pm) { page = +pm[1]; cur.body.push(''); continue; }
    let level = 0, title = '';
    const h = line.match(H_RE);
    const cn = !h && line.match(CN_H_RE);
    const sec = !h && !cn && line.trim().match(SEC_H_RE);
    if (h) { level = Math.min(h[1].length, 4); title = h[2].trim(); }
    else if (cn) { level = 1; title = `${cn[1]} ${cn[2] || ''}`.trim(); }
    else if (sec && sec[2].length <= 40 && line.trim().length <= 60) { level = /^\d+\.\d+/.test(sec[1]) ? 2 : 1; title = line.trim(); }
    if (level) {
      if (cur.body.length || cur.title) blocks.push(cur);
      if (!docTitle && level <= 2) docTitle = title;
      cur = { level, title, body: [], page };
    } else cur.body.push(line);
  }
  if (cur.body.length || cur.title) blocks.push(cur);

  let chunkIndex = 0;
  for (const block of blocks) {
    if (block.level === 1) { chapter = block.title; section = ''; subsection = ''; }
    else if (block.level === 2) { section = block.title; subsection = ''; }
    else if (block.level >= 3) { subsection = block.title; }

    const body = block.body.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const titlePath = [chapter, section, subsection].filter(Boolean).join(' / ');
    const paragraphs = body ? body.split(/\n{2,}/).map(p => p.replace(/\n/g, ' ').trim()).filter(Boolean) : [];

    // 标题自身也作为一个（短）chunk，便于命中章节概要
    if (block.title) {
      chunks.push(makeChunk(block.title.slice(0, 300), { titlePath, page: block.page, chapter, section, subsection, paragraph: 0 }));
    }

    // 段落 → chunk（贪心合并 + token 重叠，句边界对齐）
    let buffer = '', paraNo = 0, startPara = 1;
    const flush = (final = false) => {
      if (!buffer.trim()) return;
      chunks.push(makeChunk(buffer.trim(), { titlePath, page: block.page, chapter, section, subsection, paragraph: startPara }));
      if (final) buffer = '';
      else {
        // 按句边界取重叠，避免切断语义
        const sents = splitSentences(buffer);
        let tail = '';
        for (let i = sents.length - 1; i >= 0 && tail.length < overlap; i--) tail = sents[i] + (tail ? ' ' + tail : '');
        buffer = tail.slice(-overlap);
      }
      startPara = paraNo + 1;
    };
    for (const paraRaw of paragraphs) {
      for (const para of splitParagraph(paraRaw, target)) {
        paraNo++;
        if (buffer && (buffer + '\n\n' + para).length > target) flush();
        if (!buffer.trim()) startPara = paraNo;
        buffer = buffer.trim() ? `${buffer.trim()}\n\n${para}` : para;
      }
    }
    flush(true);

    function makeChunk(content, meta) {
      return {
        id: null, chunk_index: chunkIndex++, content,
        title_path: meta.titlePath, page: meta.page, chapter: meta.chapter,
        section: meta.section, paragraph: meta.paragraph,
        token_count: estimateTokens(content), char_count: content.length,
        metadata: { subsection: meta.subsection, document_title: docTitle },
      };
    }
  }
  // 没有任何标题时（纯文本），blocks 仅一段，逻辑同样成立
  return chunks.filter(Boolean);
}
