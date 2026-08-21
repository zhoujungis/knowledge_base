import { useMemo } from 'react';
import { marked } from 'marked';

marked.setOptions({ breaks: true, gfm: true });

// 将 [1] [2] 引用标记渲染为可点击的上标
function renderRefs(html, onRef) {
  return html.replace(/\[(\d{1,2})\]/g, (m, n) =>
    `<span class="sup-ref" data-ref="${n}">${n}</span>`);
}

export default function Markdown({ content = '', onRefClick, className = '' }) {
  const html = useMemo(() => {
    try { return renderRefs(marked.parse(content)); } catch { return content; }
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
