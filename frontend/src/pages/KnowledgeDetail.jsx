import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { BookOpenText, Boxes, Crown, Database, FileText, MessageCircle, Minus, Search, Settings, Trash2, UserPlus, Users } from 'lucide-react';
import { api, fmtBytes, fmtNum } from '../lib/api.jsx';
import { Badge, Button, Card, Empty, Field, Spinner, inputCls, useToast } from '../lib/ui.jsx';
import { DocRow, DocUploader } from '../components/DocUploader.jsx';
import ChatPanel from '../components/ChatPanel.jsx';

const TABS = [
  { key: 'documents', label: '文档', icon: FileText },
  { key: 'search', label: '检索', icon: Search },
  { key: 'chat', label: 'AI 对话', icon: MessageCircle },
  { key: 'members', label: '成员', icon: Users },
  { key: 'settings', label: '设置', icon: Settings },
];

export default function KnowledgeDetail() {
  const { id } = useParams();
  const loc = useLocation();
  const tab = loc.pathname.split(`/knowledge/${id}/`)[1]?.split('/')[0] || 'documents';
  const [kb, setKb] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => api(`/kb/${id}`).then(d => setKb(d.kb)).catch(e => setErr(e.message)), [id]);
  useEffect(() => { setKb(null); load(); }, [load]);

  if (err) return <PageShell><Empty title="无法打开知识库" desc={err} /></PageShell>;
  if (!kb) return <div className="h-full flex items-center justify-center"><Spinner /></div>;

  return (
    <div className="h-full flex flex-col">
      {/* 头部 */}
      <div className="border-b border-line bg-paper-card/70 backdrop-blur px-6 pt-5">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-start gap-4">
            <div className="w-13 h-13 p-1 rounded-xl border border-line flex items-center justify-center text-[26px]" style={{ background: `${kb.color}12` }}>{kb.icon}</div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-display font-black text-[21px]">{kb.name}</h1>
                {kb.tags.map(t => <Badge key={t.id} tone="neutral">{t.name}</Badge>)}
                {kb.role && <Badge tone={kb.role === 'owner' ? 'ink' : 'gold'}>{kb.role === 'owner' ? '所有者' : kb.role === 'editor' ? '编辑者' : '查看者'}</Badge>}
              </div>
              <p className="text-[12.5px] text-ink-soft mt-1 line-clamp-1">{kb.description || '暂无描述'}</p>
              <div className="flex items-center gap-4 mt-2 text-[11.5px] text-ink-faint font-mono">
                <span className="flex items-center gap-1"><FileText size={11} />{fmtNum(kb.stats.documents)} 文档</span>
                <span className="flex items-center gap-1"><Boxes size={11} />{fmtNum(kb.stats.chunks)} chunks</span>
                <span className="flex items-center gap-1"><Database size={11} />{fmtNum(kb.stats.vectors)} 向量</span>
                <span className="flex items-center gap-1"><BookOpenText size={11} />{fmtBytes(kb.stats.bytes)}</span>
                <span className="flex items-center gap-1"><MessageCircle size={11} />{fmtNum(kb.stats.qa)} 次问答</span>
              </div>
            </div>
          </div>
          <div className="flex gap-1 mt-4 overflow-x-auto -mx-1 px-1">
            {TABS.map(t => (
              <Link key={t.key} to={`/knowledge/${id}/${t.key}`}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-[13px] rounded-t-lg border-b-2 transition-colors ${
                  tab === t.key ? 'border-cinnabar text-cinnabar font-medium bg-cinnabar/5' : 'border-transparent text-ink-soft hover:text-ink hover:bg-paper-deep/50'}`}>
                <t.icon size={13.5} />{t.label}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* 内容 */}
      <div className="flex-1 min-h-0">
        {tab === 'documents' && <DocumentsTab kb={kb} onChanged={load} />}
        {tab === 'search' && <SearchTab kb={kb} />}
        {tab === 'chat' && <div className="h-full max-w-6xl mx-auto p-4"><ChatPanel kb={kb} className="h-full" /></div>}
        {tab === 'members' && <MembersTab kb={kb} onChanged={load} />}
        {tab === 'settings' && <SettingsTab kb={kb} onChanged={load} />}
      </div>
    </div>
  );
}

function PageShell({ children }) { return <div className="h-full flex items-center justify-center">{children}</div>; }

// ---------- 文档 ----------
function DocumentsTab({ kb, onChanged }) {
  const toast = useToast();
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    return api(`/docs?kb_id=${kb.id}`).then(d => setDocs(d.list)).catch(e => setError(e.message || '文档加载失败'));
  }, [kb.id]);
  useEffect(() => { load(); }, [load]);
  const [drag, setDrag] = useState(false);

  const del = async (doc) => {
    if (!window.confirm(`删除《${doc.name}》及其全部切片？`)) return;
    try { await api(`/docs/${doc.id}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); onChanged(); } catch (e) { toast(e.message, 'error'); }
  };
  const reprocess = async (doc) => {
    try { await api(`/docs/${doc.id}/reprocess`, { method: 'POST' }); toast('已重新加入队列', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };

  const onDrop = async (e) => {
    e.preventDefault(); setDrag(false);
    const files = [...(e.dataTransfer?.files || [])];
    for (const f of files) {
      const fd = new FormData(); fd.append('file', f); fd.append('kb_id', kb.id);
      try { await api('/docs/upload', { method: 'POST', form: fd }); toast(`已加入处理队列：${f.name}`, 'success'); } catch (er) { toast(`${f.name}：${er.message}`, 'error'); }
    }
    load(); onChanged();
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-6 py-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display font-bold text-[15px]">文档（{docs?.length ?? '…'}）</h3>
          <DocUploader kbId={kb.id} onUploaded={load} />
        </div>
        {error && <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-cinnabar/30 bg-cinnabar/5 px-3 py-2 text-[12.5px] text-cinnabar" role="alert"><span>{error}</span><Button size="xs" variant="outline" onClick={load}>重试</Button></div>}
        <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          className={`rounded-xl border-2 border-dashed transition-colors min-h-[100px] ${drag ? 'border-cinnabar bg-cinnabar/5' : 'border-line/80'}`}>
          {docs === null ? <Spinner /> : !docs.length ? (
            <Empty icon={FileText} title="还没有文档" desc="拖拽文件到此处，或点击右上角上传。支持 PDF / Office / Markdown / EPUB / 图片等，以及网页、YouTube、GitHub、RSS。" />
          ) : (
            <div className="p-2 space-y-2">
              {docs.map(d => <DocRow key={d.id + d.status} doc={d} onChanged={() => { load(); onChanged(); }} onDelete={del} onReprocess={reprocess} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- 检索 ----------
function SearchTab({ kb }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const doSearch = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setError('');
    try { setRes(await api('/manage/search', { method: 'POST', body: { query: q.trim(), kb_id: kb.id, top_k: 8 } })); }
    catch (e) { setError(e.message || '检索失败'); }
    setBusy(false);
  };
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-6 py-6">
        <div className="flex gap-2">
          <input className={inputCls} placeholder={`在「${kb.name}」中混合检索（Vector + BM25 + Rerank）…`} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && doSearch()} autoFocus />
          <Button onClick={doSearch} loading={busy} icon={Search}>检索</Button>
        </div>
        {error && <div className="mt-3 text-[12.5px] text-cinnabar" role="alert">{error}</div>}
        {res && (
          <div className="mt-5 space-y-2.5 fade-up">
            <div className="text-[12px] text-ink-faint font-mono">{res.results.length} 条命中 · 耗时 {res.latency_ms}ms {res.injection ? '· ⚠️ 检测到注入特征' : ''}</div>
            {res.results.map(s => (
              <div key={s.chunk_id} className="border border-line rounded-lg bg-white/50 px-4 py-3 hover:border-cinnabar/40 transition-colors">
                <div className="flex items-center gap-2 text-[12px] flex-wrap">
                  <Badge tone="red">#{s.rank}</Badge>
                  <span className="font-medium">{s.document_name}</span>
                  {s.title_path && <span className="text-ink-faint">/ {s.title_path}</span>}
                  {s.page > 0 && <span className="text-ink-faint font-mono">p.{s.page}</span>}
                  <span className="ml-auto font-mono text-jade">score {s.score.toFixed(3)}</span>
                  <span className="font-mono text-ink-faint">vec {s.vector_score.toFixed(3)}</span>
                </div>
                <p className="text-[13px] text-ink-soft mt-1.5 leading-relaxed line-clamp-3">{s.content}</p>
              </div>
            ))}
            {!res.results.length && <Empty icon={Search} title="没有命中结果" desc="换个问法，或先上传相关文档" />}
          </div>
        )}
        {!res && <div className="text-center text-[12.5px] text-ink-faint mt-16 leading-relaxed">混合检索 = 语义向量检索 × BM25 关键词检索<br />两路结果经 RRF 融合后，再由相关度重排序输出 Top-K</div>}
      </div>
    </div>
  );
}

// ---------- 成员 ----------
function MembersTab({ kb, onChanged }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
  const [busy, setBusy] = useState(false);
  const members = kb.members || [];
  const add = async () => {
    if (!email.trim()) return;
    setBusy(true);
    try { await api(`/kb/${kb.id}/members`, { method: 'POST', body: { email: email.trim(), role } }); toast('已添加成员', 'success'); setEmail(''); onChanged(); }
    catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const change = async (uid, newRole) => { try { await api(`/kb/${kb.id}/members/${uid}`, { method: 'PUT', body: { role: newRole } }); onChanged(); } catch (e) { toast(e.message, 'error'); } };
  const remove = async (uid) => { try { await api(`/kb/${kb.id}/members/${uid}`, { method: 'DELETE' }); toast('已移除', 'success'); onChanged(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-6 py-6">
        {kb.role === 'owner' && (
          <Card className="mb-4">
            <div className="text-[13px] font-medium mb-3">邀请成员（对方需已注册）</div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input className={inputCls} placeholder="member@example.com" value={email} onChange={e => setEmail(e.target.value)} />
              <select className={`${inputCls} !w-full sm:!w-32`} value={role} onChange={e => setRole(e.target.value)}>
                <option value="viewer">查看者</option><option value="editor">编辑者</option>
              </select>
              <Button onClick={add} loading={busy} icon={UserPlus}>邀请</Button>
            </div>
          </Card>
        )}
        <div className="space-y-2">
          {members.map(m => (
            <div key={m.id} className="flex items-center gap-3 border border-line rounded-lg bg-white/40 px-4 py-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-[13px] font-bold" style={{ background: '#4a5a78' }}>{(m.name || m.email)[0]?.toUpperCase()}</div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium">{m.name} {m.role === 'owner' && <Crown size={11} className="inline text-gold -mt-0.5" />}</div>
                <div className="text-[11px] text-ink-faint">{m.email}</div>
              </div>
              {kb.role === 'owner' && m.role !== 'owner' ? (
                <div className="flex items-center gap-1.5">
                  <select className="text-xs border border-line rounded-md bg-white/70 px-2 py-1.5" value={m.role} onChange={e => change(m.id, e.target.value)}>
                    <option value="viewer">查看者</option><option value="editor">编辑者</option>
                  </select>
                  <button aria-label={`移除 ${m.name || m.email}`} title="移除成员" className="p-1.5 rounded-md text-ink-faint hover:text-cinnabar hover:bg-cinnabar/10" onClick={() => remove(m.id)}><Minus size={13} /></button>
                </div>
              ) : <Badge tone={m.role === 'owner' ? 'ink' : m.role === 'editor' ? 'gold' : 'neutral'}>{m.role === 'owner' ? '所有者' : m.role === 'editor' ? '编辑者' : '查看者'}</Badge>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- 设置 ----------
function SettingsTab({ kb, onChanged }) {
  const toast = useToast();
  const nav = useNavigate();
  const [form, setForm] = useState({ name: kb.name, description: kb.description, icon: kb.icon, color: kb.color, tags: kb.tags.map(t => t.name).join(', ') });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/kb/${kb.id}`, { method: 'PUT', body: { ...form, tags: form.tags.split(/[,，\s]+/).filter(Boolean) } });
      toast('已保存', 'success'); onChanged();
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const destroy = async () => {
    if (!window.confirm(`永久删除知识库「${kb.name}」？其全部文档与向量将被清除，不可恢复。`)) return;
    if (window.confirm('再次确认删除？') !== true) return;
    try { await api(`/kb/${kb.id}`, { method: 'DELETE' }); toast('知识库已删除', 'success'); nav('/knowledge'); } catch (e) { toast(e.message, 'error'); }
  };
  if (kb.role === 'viewer') return <div className="h-full flex items-center justify-center text-sm text-ink-faint">你是该知识库的查看者，无权修改设置</div>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-2xl mx-auto px-6 py-6 space-y-4">
        <Card className="space-y-4">
          <Field label="名称"><input className={inputCls} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></Field>
          <Field label="描述"><textarea className={`${inputCls} resize-none`} rows={2} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></Field>
          <Field label="图标"><input className={`${inputCls} !w-24 text-center`} value={form.icon} onChange={e => setForm(f => ({ ...f, icon: e.target.value }))} /></Field>
          <Field label="主题色"><input type="color" className="w-14 h-9 rounded border border-line cursor-pointer" value={form.color} onChange={e => setForm(f => ({ ...f, color: e.target.value }))} /></Field>
          <Field label="标签" hint="逗号分隔"><input className={inputCls} value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} /></Field>
          <div className="flex justify-end"><Button onClick={save} loading={busy} disabled={kb.role === 'viewer'}>保存修改</Button></div>
        </Card>
        <Card className="border-cinnabar/30">
          <div className="text-[14px] font-medium text-cinnabar mb-1">危险区域</div>
          <p className="text-[12.5px] text-ink-soft mb-3">删除知识库将同时移除其中所有文档、切片与向量索引。</p>
          <Button variant="danger" icon={Trash2} onClick={destroy}>删除知识库</Button>
        </Card>
      </div>
    </div>
  );
}
