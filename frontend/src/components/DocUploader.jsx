// 文档上传 + URL 导入 + 处理进度轮询行
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, FileUp, Globe, Loader2, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { api } from '../lib/api.jsx';
import { Badge, Button, DocIcon, Modal, Progress, SourceIcon, inputCls, useToast } from '../lib/ui.jsx';

const ACCEPT = '.pdf,.docx,.doc,.pptx,.xlsx,.csv,.txt,.md,.html,.json,.xml,.epub,.png,.jpg,.jpeg,.webp,.gif';

export function DocUploader({ kbId, onUploaded }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [urlOpen, setUrlOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);

  const upload = async (files) => {
    setFileBusy(true);
    try {
      for (const f of files) {
        if (f.size > 50 * 1024 * 1024) { toast(`${f.name}：文件超过 50MB 限制`, 'error'); continue; }
        const fd = new FormData();
        fd.append('file', f); fd.append('kb_id', kbId);
        try {
          const data = await api('/docs/upload', { method: 'POST', form: fd });
          toast(`已加入处理队列：${data.document.name}`, 'success');
          onUploaded?.(data.document);
        } catch (e) { toast(`${f.name}：${e.message}`, 'error'); }
      }
    } finally {
      setFileBusy(false);
    }
  };

  return (
    <>
      <input ref={fileRef} type="file" multiple hidden accept={ACCEPT} onChange={e => { if (e.target.files.length) upload([...e.target.files]); e.target.value = ''; }} />
      <div className="flex gap-2">
        <Button size="sm" icon={FileUp} onClick={() => fileRef.current?.click()} loading={fileBusy} disabled={fileBusy}>上传文件</Button>
        <Button size="sm" variant="outline" icon={Globe} onClick={() => setUrlOpen(true)} disabled={fileBusy}>导入 URL</Button>
      </div>
      <Modal open={urlOpen} onClose={() => setUrlOpen(false)} title="从 URL 导入">
        <UrlForm busy={busy} setBusy={setBusy} kbId={kbId} onDone={() => { setUrlOpen(false); onUploaded?.(); }} />
      </Modal>
    </>
  );
}

function UrlForm({ kbId, onDone, busy, setBusy }) {
  const toast = useToast();
  const [url, setUrl] = useState('');
  const kinds = [
    ['🌐', '网页 / 微信公众号文章', '抓取正文并转为结构化文本'],
    ['▶️', 'YouTube', '抓取视频元信息建立条目'],
    ['🐙', 'GitHub Repository', '抓取 README 与仓库描述'],
    ['📡', 'RSS 订阅', '解析最新条目并合并入库'],
  ];
  const submit = async () => {
    if (!url.trim()) return toast('请输入 URL', 'error');
    setBusy(true);
    try {
      await api('/docs/import-url', { method: 'POST', body: { kb_id: kbId, url: url.trim() } });
      toast('已加入处理队列', 'success');
      onDone();
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {kinds.map(([ic, t, d]) => (
          <div key={t} className="border border-line rounded-lg px-3 py-2.5 bg-paper-deep/40">
            <div className="text-[12.5px] font-medium">{ic} {t}</div>
            <div className="text-[11px] text-ink-faint mt-0.5">{d}</div>
          </div>
        ))}
      </div>
      <input className={inputCls} type="url" inputMode="url" placeholder="https://…" value={url} onChange={e => setUrl(e.target.value)} autoFocus
        onKeyDown={e => e.key === 'Enter' && submit()} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>取消</Button>
        <Button onClick={submit} loading={busy}>导入</Button>
      </div>
    </div>
  );
}

// 单行文档状态（轮询流水线进度）
export function DocRow({ doc, onChanged, onDelete, onReprocess, showKb = false }) {
  const [pipe, setPipe] = useState(null);
  const active = doc.status === 'queued' || doc.status === 'processing';
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const timer = setInterval(async () => {
      try {
        const p = await api(`/docs/${doc.id}/status`);
        if (!stop) setPipe(p);
        if (p.doc.status === 'completed' || p.doc.status === 'failed') { stop = true; clearInterval(timer); onChanged?.(); }
      } catch { /* ignore */ }
    }, 1000);
    return () => { stop = true; clearInterval(timer); };
  }, [doc.id, doc.status]);

  const status = pipe?.doc?.status || doc.status;
  const task = pipe?.task || doc.task;
  const error = pipe?.doc?.error || doc.error;

  return (
    <div className="border border-line rounded-lg bg-white/40 px-4 py-3 hover:border-ink-faint/50 transition-colors">
      <div className="flex items-center gap-3">
        <DocIcon type={doc.type} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <Link to={`/documents/${doc.id}`} className="text-[13.5px] font-medium truncate hover:text-cinnabar transition-colors">{doc.name}</Link>
            {doc.source !== 'file' && <SourceIcon source={doc.source} />}
            {showKb && doc.kb_name && <Badge tone="neutral">{doc.kb_name}</Badge>}
          </div>
          <div className="text-[11px] text-ink-faint mt-0.5 font-mono">
            {(doc.size_bytes ? fmtB(doc.size_bytes) : '') + (doc.size_bytes ? ' · ' : '')}{doc.chunk_count || pipe?.doc?.chunk_count || 0} chunks · {(doc.text_length || 0).toLocaleString()} 字
          </div>
        </div>
        <StatusArea status={status} task={task} />
        <div className="flex items-center gap-0.5 shrink-0">
          {(status === 'failed') && (
            <button aria-label="重新处理" title="重新处理" className="p-1.5 rounded-md text-ink-faint hover:text-ink hover:bg-paper-deep" onClick={() => onReprocess?.(doc)}><RefreshCw size={13} /></button>
          )}
          <button aria-label="删除文档" title="删除" className="p-1.5 rounded-md text-ink-faint hover:text-cinnabar hover:bg-cinnabar/10" onClick={() => onDelete?.(doc)}><X size={13} /></button>
        </div>
      </div>
      {active && task && (
        <div className="mt-2.5 flex items-center gap-3">
          <div className="flex-1"><Progress value={task.progress || 0} tone={status === 'failed' ? 'gold' : 'cinnabar'} /></div>
          <div className="text-[11px] text-ink-soft font-mono shrink-0 flex items-center gap-1.5"><Loader2 size={10} className="spin" />{task.stage} · {task.progress}%</div>
        </div>
      )}
      {status === 'failed' && error && (
        <div className="mt-2 flex items-start gap-1.5 text-[11.5px] text-cinnabar"><TriangleAlert size={12} className="mt-px shrink-0" />{error}</div>
      )}
    </div>
  );
}

function StatusArea({ status, task }) {
  if (status === 'completed') return <Badge tone="green"><Check size={10} />已入库</Badge>;
  if (status === 'failed') return <Badge tone="red">失败</Badge>;
  if (status === 'processing') return <Badge tone="gold"><Loader2 size={10} className="spin" />{task?.stage || '处理中'}</Badge>;
  return <Badge tone="neutral"><Loader2 size={10} className="spin" />排队中</Badge>;
}
const fmtB = (n) => n < 1024 * 1024 ? (n / 1024).toFixed(1) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';
