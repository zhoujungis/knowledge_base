import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpenText, Boxes, Cpu, Database, FileText, MessageCircle, Plus, Upload } from 'lucide-react';
import { api, fmtBytes, fmtNum, timeAgo } from '../lib/api.jsx';
import { useAuth } from '../lib/auth.jsx';
import { Card, DocIcon, Progress, Spinner, StatCard, StatusBadge, Button } from '../lib/ui.jsx';

export default function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [kbs, setKbs] = useState(null);
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    Promise.all([api('/kb'), api('/docs')]).then(([kb, doc]) => { setKbs(kb.list); setDocs(doc.list); }).catch(e => setError(e.message || '数据加载失败'));
  }, []);

  if (error) return <div className="h-full flex items-center justify-center p-6"><div className="text-center"><div className="text-cinnabar text-sm mb-3">{error}</div><Button variant="outline" onClick={() => window.location.reload()}>重试</Button></div></div>;
  if (!kbs || !docs) return <div className="h-full flex items-center justify-center"><Spinner /></div>;

  const totals = kbs.reduce((a, k) => ({ docs: a.docs + k.stats.documents, chunks: a.chunks + k.stats.chunks, vectors: a.vectors + k.stats.vectors, qa: a.qa + k.stats.qa, bytes: a.bytes + k.stats.bytes }), { docs: 0, chunks: 0, vectors: 0, qa: 0, bytes: 0 });
  const processing = docs.filter(d => d.status === 'queued' || d.status === 'processing');
  const recent = docs.slice(0, 6);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-6 py-7">
        {/* 头部 */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between fade-up">
          <div>
            <div className="font-mono text-[11px] text-ink-faint tracking-[0.2em] mb-1.5">DASHBOARD · 工作台</div>
            <h1 className="font-display font-black text-[26px]">{greeting()}，{user.name}</h1>
            <p className="text-[13px] text-ink-soft mt-1">你的私人藏书阁已收录 <strong className="font-mono">{fmtNum(totals.chunks)}</strong> 个知识切片，今日可随时续上研究。</p>
          </div>
          <div className="flex gap-2 w-full sm:w-auto">
            <Button variant="outline" icon={Plus} className="flex-1 sm:flex-none" onClick={() => nav('/knowledge')}>新建知识库</Button>
            <Button icon={MessageCircle} className="flex-1 sm:flex-none" onClick={() => nav('/chat')}>开始提问</Button>
          </div>
        </div>

        {/* 统计 */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-6 fade-up" style={{ animationDelay: '60ms' }}>
          <StatCard label="知识库" value={fmtNum(kbs.length)} icon={BookOpenText} />
          <StatCard label="文档" value={fmtNum(totals.docs)} sub={`${fmtBytes(totals.bytes)} 存储`} icon={FileText} />
          <StatCard label="知识切片" value={fmtNum(totals.chunks)} sub="结构化分块" icon={Boxes} />
          <StatCard label="向量" value={fmtNum(totals.vectors)} sub="已建索引" icon={Database} accent="text-jade" />
          <StatCard label="问答次数" value={fmtNum(totals.qa)} sub="累计引用检索" icon={Cpu} accent="text-gold" />
        </div>

        {/* 处理中的流水线 */}
        {processing.length > 0 && (
          <Card className="mt-4 fade-up" style={{ animationDelay: '100ms' }}>
            <div className="text-[13px] font-medium mb-3 flex items-center gap-2"><Upload size={14} className="text-gold" />文档处理流水线</div>
            <PipelineList docs={processing} />
          </Card>
        )}

        <div className="grid lg:grid-cols-2 gap-4 mt-4">
          {/* 知识库概览 */}
          <Card pad={false} className="fade-up" style={{ animationDelay: '120ms' }}>
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <h3 className="font-display font-bold text-[15px]">我的知识库</h3>
              <Link to="/knowledge" className="text-xs text-cinnabar hover:underline underline-offset-4">全部 →</Link>
            </div>
            <div className="px-2 pb-3">
              {kbs.slice(0, 5).map(kb => (
                <Link key={kb.id} to={`/knowledge/${kb.id}`} className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-paper-deep/60 transition-colors group">
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center text-lg border border-line" style={{ background: `${kb.color}18` }}>{kb.icon}</div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium truncate">{kb.name}</div>
                    <div className="text-[11px] text-ink-faint">{kb.stats.documents} 文档 · {kb.stats.chunks} chunks · {kb.stats.qa} 次问答</div>
                  </div>
                  <ArrowRight size={14} className="text-ink-faint opacity-0 group-hover:opacity-100 transition-opacity" />
                </Link>
              ))}
              {!kbs.length && <div className="text-center text-sm text-ink-faint py-8">还没有知识库，去创建一个吧</div>}
            </div>
          </Card>

          {/* 最近文档 */}
          <Card pad={false} className="fade-up" style={{ animationDelay: '140ms' }}>
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <h3 className="font-display font-bold text-[15px]">最近文档</h3>
              <Link to="/documents" className="text-xs text-cinnabar hover:underline underline-offset-4">全部 →</Link>
            </div>
            <div className="px-2 pb-3">
              {recent.map(d => (
                <Link key={d.id} to={`/documents/${d.id}`} className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-paper-deep/60 transition-colors">
                  <DocIcon type={d.type} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium truncate">{d.name}</div>
                    <div className="text-[11px] text-ink-faint">{d.kb_name || '—'} · {d.chunk_count} chunks · {timeAgo(d.created_at)}</div>
                  </div>
                  <StatusBadge status={d.status === 'queued' ? 'queued' : d.status} />
                </Link>
              ))}
              {!recent.length && <div className="text-center text-sm text-ink-faint py-8">暂无文档</div>}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function PipelineList({ docs }) {
  const [, force] = useState(0);
  const [pipeline, setPipeline] = useState({});
  useEffect(() => {
    const timer = setInterval(async () => {
      const updates = {};
      for (const d of docs) {
        try { updates[d.id] = await api(`/docs/${d.id}/status`); } catch { /* ignore */ }
      }
      setPipeline(p => ({ ...p, ...updates }));
      force(x => x + 1);
    }, 1200);
    return () => clearInterval(timer);
  }, [docs.map(d => d.id).join(',')]);
  return (
    <div className="space-y-3">
      {docs.map(d => {
        const p = pipeline[d.id];
        return (
          <div key={d.id} className="flex items-center gap-3">
            <DocIcon type={d.type} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-[12.5px] mb-1">
                <span className="font-medium truncate">{d.name}</span>
                <span className="text-[11px] text-ink-faint font-mono shrink-0 ml-2">{p?.task?.stage || '排队中'} · {p?.task?.progress ?? 0}%</span>
              </div>
              <Progress value={p?.task?.progress ?? 0} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 12) return '早上好';
  if (h < 18) return '下午好';
  return '晚上好';
}
