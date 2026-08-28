import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BookOpenText, Boxes, Clock, Database, FileText, MessageCircle, Plus, Users } from 'lucide-react';
import { api, fmtBytes, fmtNum, timeAgo } from '../lib/api.jsx';
import { Badge, Button, Card, Empty, Field, inputCls, Modal, Spinner, useToast } from '../lib/ui.jsx';

const ICONS = ['📚', '⚔️', '🧑‍💻', '🎮', '🔒', '🏛️', '🧪', '🎬', '🌱', '💼', '✈️', '🎨'];
const COLORS = ['#b02a1f', '#2f6d5e', '#a97e2f', '#4a5a78', '#7a4a68', '#3a6b35'];

export default function Knowledge() {
  const nav = useNavigate();
  const [kbs, setKbs] = useState(null);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const load = () => { setError(''); return api('/kb').then(d => setKbs(d.list)).catch(e => { setKbs([]); setError(e.message || '知识库加载失败'); }); };
  useEffect(() => { load(); }, []);

  if (!kbs) return <div className="h-full flex items-center justify-center"><Spinner /></div>;

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-6 py-7">
        <div className="flex items-end justify-between fade-up">
          <div>
            <div className="font-mono text-[11px] text-ink-faint tracking-[0.2em] mb-1.5">KNOWLEDGE BASES · 知识库</div>
            <h1 className="font-display font-black text-[26px]">我的书架</h1>
            <p className="text-[13px] text-ink-soft mt-1">按主题整理文档与知识，每个书架独立检索、独立对话。</p>
          </div>
          <Button icon={Plus} onClick={() => setShowCreate(true)}>新建知识库</Button>
        </div>

        {error ? (
          <Card className="mt-8 text-center"><div className="text-sm text-cinnabar mb-3">{error}</div><Button variant="outline" onClick={load}>重试</Button></Card>
        ) : !kbs.length ? (
          <Card className="mt-8">
            <Empty icon={BookOpenText} title="书架空空如也" desc="创建第一个知识库，把 PDF、网页、笔记统统收进来" action={<Button icon={Plus} onClick={() => setShowCreate(true)}>新建知识库</Button>} />
          </Card>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 mt-6">
            {kbs.map((kb, i) => (
              <div key={kb.id} className="fade-up group relative" style={{ animationDelay: `${i * 50}ms` }}>
                <Link to={`/knowledge/${kb.id}`} className="block bg-paper-card border border-line rounded-xl p-5 hover:shadow-lg hover:border-ink-faint/50 hover:-translate-y-0.5 transition-all h-full">
                  <div className="flex items-start justify-between">
                    <div className="w-11 h-11 rounded-xl flex items-center justify-center text-[22px] border border-line" style={{ background: `${kb.color}15` }}>{kb.icon}</div>
                    <div className="flex items-center gap-1.5">
                      {kb.role !== 'owner' && <Badge tone="gold">成员</Badge>}
                      {kb.members.length > 1 && <Badge tone="neutral"><Users size={10} />{kb.members.length}</Badge>}
                    </div>
                  </div>
                  <h3 className="font-display font-bold text-[17px] mt-3.5 group-hover:text-cinnabar transition-colors">{kb.name}</h3>
                  <p className="text-[12.5px] text-ink-soft mt-1 line-clamp-2 min-h-[36px] leading-relaxed">{kb.description || '暂无描述'}</p>
                  {kb.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2.5">{kb.tags.map(t => <Badge key={t.id} tone="neutral">{t.name}</Badge>)}</div>
                  )}
                  <div className="grid grid-cols-3 gap-2 mt-4 pt-3.5 border-t border-line/70">
                    <Stat icon={FileText} v={kb.stats.documents} l="文档" />
                    <Stat icon={Boxes} v={kb.stats.chunks} l="Chunks" />
                    <Stat icon={Database} v={kb.stats.vectors} l="向量" />
                    <Stat icon={MessageCircle} v={kb.stats.qa} l="问答" />
                    <Stat icon={BookOpenText} v={fmtBytes(kb.stats.bytes)} l="存储" />
                    <Stat icon={Clock} v={timeAgo(kb.updated_at)} l="更新" />
                  </div>
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
      <CreateModal open={showCreate} onClose={() => setShowCreate(false)} onCreated={(id) => nav(`/knowledge/${id}`)} />
    </div>
  );
}

function Stat({ icon: Icon, v, l }) {
  return (
    <div className="min-w-0">
      <div className="font-mono text-[13px] font-semibold flex items-center gap-1 truncate"><Icon size={11} className="text-ink-faint shrink-0" />{fmtNum(v)}</div>
      <div className="text-[10px] text-ink-faint mt-0.5">{l}</div>
    </div>
  );
}

export function CreateModal({ open, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', description: '', icon: '📚', color: COLORS[0], tags: '' });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!form.name.trim()) return toast('请输入名称', 'error');
    setBusy(true);
    try {
      const data = await api('/kb', { method: 'POST', body: { ...form, tags: form.tags.split(/[,，\s]+/).filter(Boolean) } });
      toast('知识库已创建', 'success');
      onClose(); onCreated?.(data.kb.id);
    } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  return (
    <Modal open={open} onClose={onClose} title="新建知识库">
      <div className="space-y-4">
        <Field label="名称"><input className={inputCls} placeholder="如：三国研究" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} autoFocus /></Field>
        <Field label="描述"><textarea className={`${inputCls} resize-none`} rows={2} placeholder="这个知识库存放什么？" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></Field>
        <Field label="图标">
          <div className="flex flex-wrap gap-1.5">
            {ICONS.map(ic => <button type="button" aria-label={`选择图标 ${ic}`} key={ic} onClick={() => setForm(f => ({ ...f, icon: ic }))} className={`w-9 h-9 rounded-lg border text-lg transition-all ${form.icon === ic ? 'border-cinnabar bg-cinnabar/10 scale-110' : 'border-line hover:border-ink-faint'}`}>{ic}</button>)}
          </div>
        </Field>
        <Field label="主题色">
          <div className="flex gap-2">
            {COLORS.map(c => <button type="button" aria-label={`选择主题色 ${c}`} key={c} onClick={() => setForm(f => ({ ...f, color: c }))} className={`w-7 h-7 rounded-full transition-transform ${form.color === c ? 'scale-110 ring-2 ring-offset-2 ring-ink/40' : ''}`} style={{ background: c }} />)}
          </div>
        </Field>
        <Field label="标签" hint="逗号分隔"><input className={inputCls} placeholder="历史, 三国志" value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} /></Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button onClick={submit} loading={busy}>创建</Button>
        </div>
      </div>
    </Modal>
  );
}
