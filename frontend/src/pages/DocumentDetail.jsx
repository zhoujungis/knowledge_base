import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Blocks, Braces, FileText, RefreshCw, Sparkles, Trash2, Wrench } from 'lucide-react';
import { api, fmtBytes, fmtDateFull, fmtNum, timeAgo } from '../lib/api.jsx';
import { Badge, Button, DocIcon, Empty, Spinner, StatusBadge, useToast } from '../lib/ui.jsx';
import Markdown from '../lib/Markdown.jsx';
import ChatPanel from '../components/ChatPanel.jsx';

export default function DocumentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [doc, setDoc] = useState(null);
  const [tab, setTab] = useState('preview'); // preview | chunks | tasks
  const [raw, setRaw] = useState(null);
  const [previewSrc, setPreviewSrc] = useState('');

  const load = useCallback(() => api(`/docs/${id}`).then(d => setDoc(d.document)).catch(e => toast(e.message, 'error')), [id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    // 文本类型加载原文
    setRaw(null);
    if (!doc || doc.source !== 'file') return;
    let cancelled = false;
    if (['md', 'txt', 'csv', 'html', 'json', 'xml'].includes(doc.type)) {
      api(`/docs/${id}/raw`, { raw: true }).then(async r => { if (r.ok && !cancelled) setRaw(await r.text()); }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [doc?.id]);

  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    if (!doc || doc.source !== 'file' || !/pdf|png|jpg|jpeg|webp|gif/.test(doc.type)) return undefined;
    api(`/docs/${id}/raw`, { raw: true }).then(async response => {
      if (!response.ok) throw new Error('预览加载失败');
      objectUrl = URL.createObjectURL(await response.blob());
      if (!cancelled) setPreviewSrc(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }).catch(e => toast(e.message, 'error'));
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); setPreviewSrc(''); };
  }, [doc?.id, id, toast]);

  if (!doc) return <div className="h-full flex items-center justify-center"><Spinner /></div>;

  const active = doc.status === 'queued' || doc.status === 'processing';
  const canPreviewFile = doc.source === 'file' && /pdf|png|jpg|jpeg|webp|gif/.test(doc.type);
  const previewUrl = canPreviewFile ? previewSrc : null;
  const isImage = /png|jpg|jpeg|webp|gif/.test(doc.type);

  const reprocess = async () => {
    try { await api(`/docs/${id}/reprocess`, { method: 'POST' }); toast('重新处理已入队', 'success'); setTimeout(load, 600); }
    catch (e) { toast(e.message, 'error'); }
  };
  const del = async () => {
    if (!window.confirm(`删除《${doc.name}》？`)) return;
    try { await api(`/docs/${id}`, { method: 'DELETE' }); toast('已删除', 'success'); navigate('/documents', { replace: true }); }
    catch (e) { toast(e.message, 'error'); }
  };
  const summary = async () => {
    try { toast('正在生成摘要…'); const d = await api(`/docs/${id}/summary`, { method: 'POST' }); toast(d.summary, 'success'); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="border-b border-line bg-paper-card/70 px-4 md:px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center gap-3 flex-wrap">
          <Link to="/documents" aria-label="返回文档中心" title="返回文档中心" className="p-1.5 rounded-md text-ink-faint hover:text-ink hover:bg-paper-deep"><ArrowLeft size={16} /></Link>
          <DocIcon type={doc.type} size={20} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display font-bold text-[17px] truncate max-w-[420px]">{doc.name}</h1>
              <StatusBadge status={doc.status} />
              <Badge tone="neutral">{doc.type.toUpperCase()}</Badge>
              {doc.source !== 'file' && <Badge tone="gold">{({ url: '网页', youtube: 'YouTube', github: 'GitHub', file: '文件' })[doc.source] || doc.source}</Badge>}
            </div>
            <div className="text-[11.5px] text-ink-faint mt-0.5 font-mono">
              <Link to={`/knowledge/${doc.kb_id}`} className="hover:text-cinnabar">{doc.kb_name}</Link> · {fmtBytes(doc.size_bytes)} · {fmtNum(doc.chunk_count)} chunks · {fmtNum(doc.text_length)} 字 · {fmtNum(doc.qa_count)} 次问答 · {timeAgo(doc.created_at)}
            </div>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <Button variant="outline" size="sm" icon={Sparkles} onClick={summary}>摘要</Button>
            <Button variant="outline" size="sm" icon={RefreshCw} onClick={reprocess} disabled={active}>重处理</Button>
            <Button variant="danger" size="sm" icon={Trash2} onClick={del}>删除</Button>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-0 max-w-7xl w-full mx-auto">
        {/* 左：预览 / Chunks / 任务 */}
        <div className="min-w-0 border-r border-line flex flex-col">
          <div className="flex gap-1 px-4 pt-3 border-b border-line bg-paper-card/50">
            {[['preview', '原文预览', FileText], ['chunks', `Chunks（${doc.chunk_count}）`, Blocks], ['tasks', '处理记录', Wrench]].map(([k, l, Icon]) => (
              <button key={k} onClick={() => setTab(k)} className={`flex items-center gap-1.5 px-3 py-2 text-[12.5px] rounded-t-md border-b-2 ${tab === k ? 'border-cinnabar text-cinnabar font-medium' : 'border-transparent text-ink-soft hover:text-ink'}`}>
                <Icon size={13} />{l}
              </button>
            ))}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {tab === 'preview' && (
              previewUrl ? (isImage ? <div className="w-full h-full p-5 flex items-center justify-center bg-paper-deep/40"><img src={previewUrl} alt={doc.name} className="max-w-full max-h-full object-contain rounded-md shadow-sm" /></div> : <iframe title="文档预览" src={previewUrl} className="w-full h-full border-0 bg-paper-deep/40" />)
                : canPreviewFile ? <Spinner text="正在加载预览…" />
                : doc.source !== 'file' ? <div className="p-6"><Empty icon={Braces} title="URL 导入文档" desc={`来源：${doc.source_url}`} /></div>
                : raw !== null ? (
                  <div className="p-6">
                    {doc.type === 'md' ? <Markdown content={raw} /> : <pre className="font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink-soft">{raw}</pre>}
                  </div>
                ) : <div className="p-6"><Empty icon={FileText} title="该格式暂不支持在线预览" desc="PDF / 图片 / Markdown / 文本类可直接预览，Office 文档请下载查看" /></div>
            )}
            {tab === 'chunks' && <ChunkBrowser docId={id} />}
            {tab === 'tasks' && <TaskHistory docId={id} />}
          </div>
        </div>

        {/* 右：只问这个文档 */}
        <div className="min-w-0 min-h-[520px] flex flex-col p-3 gap-2 bg-paper-deep/30">
          <div className="text-[11px] font-mono text-ink-faint tracking-widest px-1">ASK THIS DOCUMENT · 只问这个文档</div>
          <ChatPanel docScope={{ id: doc.id, name: doc.name }} className="flex-1 min-h-0" />
        </div>
      </div>
    </div>
  );
}

function ChunkBrowser({ docId }) {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); return api(`/docs/${docId}/chunks?page=${page}&limit=15`).then(setData).catch(e => setError(e.message || '切片加载失败')); };
  useEffect(() => { load(); }, [docId, page]);
  if (error && !data) return <div className="p-6 text-center"><div className="text-sm text-cinnabar mb-3" role="alert">{error}</div><Button variant="outline" onClick={load}>重试</Button></div>;
  if (!data) return <Spinner />;
  return (
    <div className="p-4 space-y-2">
      {data.list.map(c => (
        <div key={c.id} className="border border-line rounded-lg bg-white/40 overflow-hidden">
          <button className="w-full text-left px-3.5 py-2.5 flex items-center gap-2 hover:bg-paper-deep/50" onClick={() => setOpen(open === c.id ? null : c.id)}>
            <span className="font-mono text-[11px] text-cinnabar shrink-0">#{String(c.chunk_index).padStart(3, '0')}</span>
            <span className="text-[12px] text-ink-soft truncate flex-1">{c.title_path || '（无层级）'}</span>
            {c.page > 0 && <span className="text-[10.5px] font-mono text-ink-faint shrink-0">p.{c.page}</span>}
            <span className="text-[10.5px] font-mono text-ink-faint shrink-0">{c.token_count} tok</span>
          </button>
          {open === c.id && <div className="px-3.5 pb-3 text-[13px] text-ink-soft leading-relaxed border-t border-line/60 pt-2.5 whitespace-pre-wrap">{c.content}</div>}
        </div>
      ))}
      <div className="flex items-center justify-center gap-3 pt-2 text-[12.5px]">
        <Button variant="outline" size="xs" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>上一页</Button>
        <span className="font-mono text-ink-faint">{data.page}/{data.pages}</span>
        <Button variant="outline" size="xs" disabled={page >= data.pages} onClick={() => setPage(p => p + 1)}>下一页</Button>
      </div>
    </div>
  );
}

function TaskHistory({ docId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); return api(`/docs/${docId}/tasks`).then(setData).catch(e => setError(e.message || '任务日志加载失败')); };
  useEffect(() => {
    load();
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [docId]);
  if (error && !data) return <div className="p-6 text-center"><div className="text-sm text-cinnabar mb-3" role="alert">{error}</div><Button variant="outline" onClick={load}>重试</Button></div>;
  if (!data) return <Spinner />;
  return (
    <div className="p-4 space-y-4">
      <div className="space-y-2">
        {data.tasks.map(t => (
          <div key={t.id} className="border border-line rounded-lg bg-white/40 px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px]">
              <StatusBadge status={t.status === 'completed' ? 'completed_task' : t.status} />
              <span className="font-medium">{t.type === 'ingest' ? '全量处理流水线' : t.type}</span>
              <span className="ml-auto font-mono text-[11px] text-ink-faint">尝试 {t.attempts}/{t.max_attempts} · {fmtDateFull(t.created_at)}</span>
            </div>
            {t.error && <div className="text-[11.5px] text-cinnabar mt-1.5">{t.error}</div>}
          </div>
        ))}
        {!data.tasks.length && <Empty icon={Wrench} title="暂无任务记录" />}
      </div>
      <div>
        <div className="text-[11px] font-mono text-ink-faint tracking-widest mb-2">PIPELINE LOG</div>
        <div className="bg-night text-[#d8cfb8] rounded-lg p-3.5 font-mono text-[11.5px] leading-relaxed max-h-56 overflow-y-auto">
          {data.logs.map(l => (
            <div key={l.id}><span className="text-[#7d7259]">{l.created_at.slice(11, 19)}</span> <span className={l.level === 'error' ? 'text-[#e2604f]' : 'text-jade'}>[{l.level}]</span> {l.message}</div>
          ))}
          {!data.logs.length && <div className="text-[#7d7259]">（无日志）</div>}
        </div>
      </div>
    </div>
  );
}
