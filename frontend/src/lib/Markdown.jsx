import { useMemo } from 'react';
import { marked } from 'marked';

marked.setOptions({ breaks: true, gfm: true });

// DOM allowlist sanitizer for generated Markdown HTML.
function sanitize(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const blocked = new Set(['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'form', 'input', 'textarea', 'button', 'svg', 'math']);
  for (const el of [...doc.body.querySelectorAll('*')]) {
    if (blocked.has(el.tagName.toLowerCase())) { el.remove(); continue; }
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim();
      if (name.startsWith('on') || name === 'style' || name === 'srcdoc') el.removeAttribute(attr.name);
      if (name === 'href' || name === 'src') {
        const isDataImage = name === 'src' && /^data:image\/(?:png|jpe?g|gif|webp);/i.test(value);
        const isRelative = value.startsWith('#') || (value.startsWith('/') && !value.startsWith('//')) || value.startsWith('./') || value.startsWith('../');
        const isExternal = /^https?:\/\//i.test(value) || /^mailto:/i.test(value);
        const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value) || value.startsWith('//');
        if (!isDataImage && !isRelative && !isExternal && (hasScheme || !value)) el.removeAttribute(attr.name);
        if (/^data:/i.test(value) && !isDataImage) el.removeAttribute(attr.name);
      }
    }
  }
  return doc.body.innerHTML;
}

// 将 [1] [2] 引用标记渲染为可点击的上标
function renderRefs(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (node.parentElement?.closest('pre, code, a')) continue;
    const re = /\[(\d{1,2})\]/g;
    let match; let last = 0; const frag = doc.createDocumentFragment();
    while ((match = re.exec(node.nodeValue))) {
      frag.append(node.nodeValue.slice(last, match.index));
      const span = doc.createElement('span'); span.className = 'sup-ref'; span.dataset.ref = match[1]; span.textContent = match[1];
      frag.append(span); last = match.index + match[0].length;
    }
    if (last) { frag.append(node.nodeValue.slice(last)); node.replaceWith(frag); }
  }
  return doc.body.innerHTML;
}

export default function Markdown({ content = '', onRefClick, className = '' }) {
  const html = useMemo(() => {
    try {
      const raw = marked.parse(content);
      const safe = sanitize(raw);
      return renderRefs(safe);
    } catch { return sanitize(content); }
  }, [content]);
  return (
    <div
      className={`md-body ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const ref = e.target.closest?.('[data-ref]');
        if (ref && onRefClick) onRefClick(+ref.dataset.ref);
      }}
    />
  );
}
