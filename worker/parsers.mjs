// 多格式解析器：PDF/DOCX/PPTX/XLSX/CSV/TXT/MD/HTML/JSON/XML/EPUB/图片 + URL/YouTube/GitHub/RSS/微信公众号
// Pages 版：ZIP 解析使用纯 JS 的 fflate，避免 Node 依赖。
import { unzipSync } from 'fflate';
import { bad } from './util.mjs';

const dec = new TextDecoder();
// 归一化为 Uint8Array（兼容 Buffer / ArrayBuffer / Uint8Array）
const toU8 = (b) => b instanceof Uint8Array ? b : new Uint8Array(b instanceof ArrayBuffer ? b : b.buffer ?? b);
function toText(b) {
  const bytes = toU8(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // GB18030 is a superset of GBK and is the common encoding for legacy Chinese text files.
    try { return new TextDecoder('gb18030').decode(bytes); }
    catch { return dec.decode(bytes); }
  }
}
// fflate 解包为 { filename: Uint8Array }
const readZip = (buffer) => {
  const files = unzipSync(toU8(buffer));
  const names = Object.keys(files);
  if (names.length > 10000) throw bad('压缩文档条目过多');
  const total = names.reduce((sum, name) => sum + (files[name]?.byteLength || 0), 0);
  if (total > 200 * 1024 * 1024) throw bad('压缩文档解压后超过 200MB 限制');
  return files;
};

export const FILE_TYPES = {
  pdf: { ext: '.pdf', mime: 'application/pdf', label: 'PDF' },
  docx: { ext: '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word' },
  doc: { ext: '.doc', mime: 'application/msword', label: 'Word (旧版)' },
  pptx: { ext: '.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PPT' },
  xlsx: { ext: '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'Excel' },
  csv: { ext: '.csv', mime: 'text/csv', label: 'CSV' },
  txt: { ext: '.txt', mime: 'text/plain', label: '文本' },
  md: { ext: '.md', mime: 'text/markdown', label: 'Markdown' },
  html: { ext: '.html', mime: 'text/html', label: 'HTML' },
  json: { ext: '.json', mime: 'application/json', label: 'JSON' },
  xml: { ext: '.xml', mime: 'application/xml', label: 'XML' },
  epub: { ext: '.epub', mime: 'application/epub+zip', label: 'EPUB' },
  png: { ext: '.png', mime: 'image/png', label: '图片' },
  jpg: { ext: '.jpg', mime: 'image/jpeg', label: '图片' },
  jpeg: { ext: '.jpeg', mime: 'image/jpeg', label: '图片' },
  webp: { ext: '.webp', mime: 'image/webp', label: '图片' },
  gif: { ext: '.gif', mime: 'image/gif', label: '图片' },
};
export const MAX_FILE_SIZE = 50 * 1024 * 1024;
export const ALLOWED_EXTS = new Set(Object.keys(FILE_TYPES));
// 魔数校验：防后缀欺骗
const MAGIC = {
  pdf: [0x25, 0x50, 0x44, 0x46],
  png: [0x89, 0x50, 0x4E, 0x47],
  jpg: [0xFF, 0xD8, 0xFF],
  zip: [0x50, 0x4B], // docx/pptx/xlsx/epub 均为 zip
};
export function validateMagic(buffer, type) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (type === 'pdf' && !MAGIC.pdf.every((b, i) => bytes[i] === b)) return false;
  if (type === 'png' && !MAGIC.png.every((b, i) => bytes[i] === b)) return false;
  if ((type === 'jpg' || type === 'jpeg') && !MAGIC.jpg.every((b, i) => bytes[i] === b)) return false;
  if (['docx', 'pptx', 'xlsx', 'epub'].includes(type) && !MAGIC.zip.every((b, i) => bytes[i] === b)) return false;
  return true;
}

const clean = (s) => s.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// ---------- 基础文本工具 ----------
export function htmlToText(html) {
  let s = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(h1)[^>]*>/gi, '\n\n# ').replace(/<(h2)[^>]*>/gi, '\n\n## ')
    .replace(/<(h3)[^>]*>/gi, '\n\n### ').replace(/<(h4|h5|h6)[^>]*>/gi, '\n\n#### ')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<(p|div|section|article|li|tr|br)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\u00a0/g, ' ');
  return clean(s.split('\n').map(l => l.trim()).join('\n'));
}

// ---------- 各格式解析（返回 { text, pageCount, meta }） ----------
async function parsePdf(buffer) {
  const pdf = (await import('pdf-parse/lib/pdf-parse.js')).default;
  const pages = [];
  let idx = 0;
  const render = (pageData) => pageData.getTextContent().then((tc) => {
    const pageIndex = idx++;
    let lastY = null, text = '';
    for (const item of tc.items) {
      if (!item.str) continue;
      const y = item.transform[5];
      if (lastY !== null && Math.abs(y - lastY) > 3) text += '\n';
      text += item.str + ' ';
      lastY = y;
    }
    pages[pageIndex] = text.trim();
    return text;
  });
  const data = await pdf(buffer, { pagerender: render });
  const text = pages.map((p, i) => `\u000c${i + 1}\n${p}`).join('\n\n');
  return { text, pageCount: data.numpages || pages.length, meta: { title: data.info?.Title || '' } };
}

async function parseDocx(buffer) {
  const mammoth = await import('mammoth');
  const res = await mammoth.convertToHtml({ buffer });
  return { text: htmlToText(res.value), pageCount: 0, meta: {} };
}

function parsePptx(buffer) {
  const zip = readZip(buffer);
  const names = Object.keys(zip).filter(e => /^ppt\/slides\/slide\d+\.xml$/.test(e))
    .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  const parts = names.map((name, i) => {
    const xml = dec.decode(zip[name]);
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(m => m[1]
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).filter(Boolean);
    return `幻灯片 ${i + 1}\n${texts.join('\n')}`;
  });
  return { text: clean(parts.join('\n\n')), pageCount: names.length, meta: {} };
}

function parseXlsx(buffer) {
  const zip = readZip(buffer);
  let shared = [];
  const ss = zip['xl/sharedStrings.xml'];
  if (ss) shared = [...dec.decode(ss).matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map(m => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join(''));
  const sheets = Object.keys(zip).filter(e => /^xl\/worksheets\/sheet\d+\.xml$/.test(e))
    .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  const parts = sheets.map((name, i) => {
    const xml = dec.decode(zip[name]);
    const rows = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(rm => {
      const cells = [...rm[1].matchAll(/<c[^>]*?(?: t="(\w+)")?[^>]*>(?:[\s\S]*?<v>([\s\S]*?)<\/v>)?[\s\S]*?<\/c>|<c[^>]*?(?: t="(\w+)")?[^>]*\/>/g)];
      return cells.map(cm => {
        const t = cm[1] || cm[3], v = cm[2];
        if (v === undefined) return '';
        return t === 's' ? (shared[+v] || '') : v;
      }).join(' | ');
    }).filter(r => r.replace(/[|\s]/g, ''));
    return `工作表 ${i + 1}\n${rows.join('\n')}`;
  });
  return { text: clean(parts.join('\n\n')), pageCount: sheets.length, meta: {} };
}

function parseEpub(buffer) {
  const zip = readZip(buffer);
  const entries = Object.keys(zip).filter(e => /\.(x?html|htm)$/i.test(e));
  const parts = entries.map(e => htmlToText(dec.decode(zip[e]))).filter(t => t.length > 20);
  return { text: clean(parts.join('\n\n')), pageCount: parts.length, meta: {} };
}

function stripXml(s) {
  return clean(s.replace(/<\?xml[\s\S]*?\?>/, '').replace(/<!DOCTYPE[\s\S]*?>/, '').replace(/<[^>]+>/g, ' '));
}

export async function parseFile(buffer, type, name) {
  switch (type) {
    case 'pdf': return parsePdf(buffer);
    case 'docx': return parseDocx(buffer);
    case 'doc': throw bad('.doc 旧格式暂不支持，请另存为 .docx 后上传');
    case 'pptx': return parsePptx(buffer);
    case 'xlsx': return parseXlsx(buffer);
    case 'epub': return parseEpub(buffer);
    case 'json': {
      try {
        const obj = JSON.parse(toText(buffer).slice(0, 400000));
        return { text: JSON.stringify(obj, null, 2).slice(0, 400000), pageCount: 0, meta: {} };
      } catch { throw bad('JSON 解析失败：文件格式不合法'); }
    }
    case 'xml': return { text: stripXml(toText(buffer).slice(0, 500000)), pageCount: 0, meta: {} };
    case 'html': return { text: htmlToText(toText(buffer)), pageCount: 0, meta: {} };
    case 'csv': case 'txt': case 'md':
      return { text: toText(buffer).replace(/^[\ufeff]/, '').slice(0, 600000), pageCount: 0, meta: {} };
    case 'png': case 'jpg': case 'jpeg': case 'webp': case 'gif':
      return { text: `[图片文件] ${name}\n该文件为图片，当前版本未启用 OCR，暂无法抽取文本内容。`, pageCount: 0, meta: { kind: 'image' } };
    default: throw bad(`不支持的文件类型：${type}`);
  }
}

// ---------- 网络来源（SSRF 防护：禁止私有网段） ----------
export function isPrivateHost(host) {
  const value = String(host || '').replace(/[\[\]]/g, '').toLowerCase().replace(/\.$/, '');
  if (value === 'localhost' || value.endsWith('.localhost') || value.endsWith('.local')) return true;
  if (value.includes(':')) return value === '::1' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb') || value.startsWith('::ffff:10.') || value.startsWith('::ffff:127.') || value.startsWith('::ffff:192.168.') || value.startsWith('::ffff:172.');
  const parts = value.split('.');
  if (parts.length === 4 && parts.every(p => /^\d+$/.test(p) && +p <= 255)) {
    const [a, b] = parts.map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) return false;
    const a = Math.floor(n / 0x1000000), b = Math.floor(n / 0x10000) % 256;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return false;
}
function assertPublicUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) throw new Error('仅支持 http(s)');
    if (isPrivateHost(u.hostname)) throw bad('禁止访问内网地址');
  } catch (e) {
    if (e instanceof Error && e.message.includes('禁止')) throw e;
    throw bad('URL 格式不正确');
  }
}
const fetchTimeout = async (url, init = {}, ms = 15000, redirects = 0) => {
  assertPublicUrl(url);
  const res = await fetch(url, { ...init, redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (ShuGe-Bot)', ...(init.headers || {}) }, signal: AbortSignal.timeout(ms) });
  if (res.status >= 300 && res.status < 400) {
    if (redirects >= 3) throw bad('URL 重定向次数过多');
    const location = res.headers.get('location');
    if (!location) throw bad('URL 重定向地址无效');
    return fetchTimeout(new URL(location, url).toString(), init, ms, redirects + 1);
  }
  const length = Number(res.headers.get('content-length'));
  if (Number.isFinite(length) && length > 2 * 1024 * 1024) throw bad('远程内容超过 2MB 限制');
  return res;
};

async function readTextLimited(res, maxBytes = 2 * 1024 * 1024) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { await reader.cancel(); throw bad('远程内容超过 2MB 限制'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export async function parseUrl(sourceUrl) {
  const url = String(sourceUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) throw bad('URL 必须以 http:// 或 https:// 开头');
  assertPublicUrl(url);

  // YouTube：oEmbed 获取元信息
  if (/youtube\.com\/watch|youtu\.be\//.test(url)) {
    const o = await fetchTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`).then(r => r.ok ? r.json() : null).catch(() => null);
    const title = o?.title || 'YouTube 视频';
    const text = `# ${title}\n\n来源：YouTube\n作者：${o?.author_name || '未知'}\n链接：${url}\n\n${o?.author_name ? `本条目由视频《${title}》的元数据生成（演示环境不做字幕转写）。` : ''}`;
    return { text, name: title, pageCount: 0, meta: { kind: 'youtube' } };
  }
  // GitHub 仓库：README + 描述
  const gh = url.match(/github\.com\/([\w.-]+)\/([\w.-]+)\/?$/);
  if (gh) {
    const [owner, repo] = [gh[1], gh[2].replace(/\.git$/, '')];
    const info = await fetchTimeout(`https://api.github.com/repos/${owner}/${repo}`, {}, 10000).then(r => r.ok ? r.json() : null).catch(() => null);
    let readme = '';
    for (const branch of ['HEAD', 'master', 'main']) {
      try {
        const r = await fetchTimeout(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/README.md`, {}, 10000);
        if (r.ok) { readme = await readTextLimited(r); break; }
      } catch { /* try next */ }
    }
    const text = `# ${owner}/${repo}\n\n描述：${info?.description || '无'}\nStars：${info?.stargazers_count ?? '-'}　语言：${info?.language || '-'}\n链接：${url}\n\n${readme.slice(0, 200000)}`;
    return { text, name: `${owner}/${repo}`, pageCount: 0, meta: { kind: 'github' } };
  }
  // RSS / 普通网页（含微信公众号文章）
  const res = await fetchTimeout(url).catch(() => { throw bad('无法访问该 URL（网络不可达或超时）'); });
  if (!res.ok) throw bad(`抓取失败：HTTP ${res.status}`);
  const body = await readTextLimited(res);
  if (/<rss|<feed[\s>]/i.test(body.slice(0, 2000))) {
    const items = [...body.matchAll(/<item>([\s\S]*?)<\/item>|<entry>([\s\S]*?)<\/entry>/g)].slice(0, 40).map(m => {
      const xml = m[1] || m[2];
      const pick = (tag) => { const mm = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')); return mm ? stripXml(mm[1]).slice(0, 800) : ''; };
      return `## ${pick('title') || '（无标题）'}\n\n${pick('description') || pick('summary')}`;
    });
    const title = (body.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || 'RSS 订阅').trim();
    return { text: clean(`# ${title}\n\n${items.join('\n\n')}`), name: title, pageCount: items.length, meta: { kind: 'rss' } };
  }
  const title = (body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim() || url;
  const isWechat = /mp\.weixin\.com/.test(url);
  const text = htmlToText(body);
  if (text.length < 40) throw bad('页面没有可抽取的正文内容');
  return { text: `# ${title}\n\n${text}`.slice(0, 600000), name: title.slice(0, 80), pageCount: 0, meta: { kind: isWechat ? 'wechat' : 'web' } };
}
