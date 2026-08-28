import { useEffect, useState } from 'react';
import { FileText, RotateCw } from 'lucide-react';
import { api } from '../lib/api.jsx';
import { Button, Card, Empty, Spinner, useToast } from '../lib/ui.jsx';
import { DocRow } from '../components/DocUploader.jsx';

export default function Documents() {
  const toast = useToast();
  const [docs, setDocs] = useState(null);
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  const load = () => { setError(''); return api(`/docs${filter ? `?status=${filter}` : ''}`).then(d => setDocs(d.list)).catch(e => { setDocs([]); setError(e.message || '文档加载失败'); }); };
  useEffect(() => { load(); }, [filter]);

  const del = async (doc) => {
    if (!window.confirm(`删除《${doc.name}》？`)) return;
    try { await api(`/docs/${doc.id}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  const reprocess = async (doc) => {
    try { await api(`/docs/${doc.id}/reprocess`, { method: 'POST' }); toast('已重新加入处理队列', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };

  const shown = (docs || []).filter(d => !q || d.name.toLowerCase().includes(q.toLowerCase()) || (d.kb_name || '').includes(q));

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto px-6 py-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between fade-up">
          <div>
            <div className="font-mono text-[11px] text-ink-faint tracking-[0.2em] mb-1.5">DOCUMENTS · 文档中心</div>
            <h1 className="font-display font-black text-[26px]">全部文档</h1>
            <p className="text-[13px] text-ink-soft mt-1">跨知识库查看、搜索与管理你的所有文档。</p>
          </div>
          <input aria-label="搜索文件名或知识库" className="rounded-md border border-line bg-white/70 px-3 py-2 text-sm w-full sm:w-56" placeholder="搜索文件名 / 知识库…" value={q} onChange={e => setQ(e.target.value)} />
        </div>

        <div className="flex gap-1.5 mt-5">
          {[['', '全部'], ['processing', '处理中'], ['completed', '已入库'], ['failed', '失败']].map(([v, l]) => (
            <button key={v} onClick={() => setFilter(v)} className={`px-3 py-1.5 rounded-md text-[12.5px] transition-colors border ${filter === v ? 'bg-ink text-paper border-ink' : 'bg-paper-card border-line text-ink-soft hover:text-ink'}`}>{l}</button>
          ))}
          <Button variant="ghost" size="sm" icon={RotateCw} onClick={load} className="ml-auto">刷新</Button>
        </div>

        {docs === null ? <Spinner /> : error ? (
          <Card className="mt-5 text-center"><div className="text-sm text-cinnabar mb-3">{error}</div><Button variant="outline" onClick={load}>重试</Button></Card>
        ) : !shown.length ? (
          <Card className="mt-5"><Empty icon={FileText} title="没有文档" desc="进入任意知识库上传文档，或直接导入网页 URL" /></Card>
        ) : (
          <div className="mt-4 space-y-2 pb-6">
            {shown.map(d => <DocRow key={d.id + d.status} doc={d} showKb onChanged={load} onDelete={del} onReprocess={reprocess} />)}
          </div>
        )}
      </div>
    </div>
  );
}
