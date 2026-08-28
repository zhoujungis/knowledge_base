import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Activity, BarChart3, BookOpenText, Bot, Boxes, Check, Coins, Cpu, FileText, Plug, Plus, RotateCw, ScrollText, ShieldAlert, Users, Wrench, X } from 'lucide-react';
import { api, fmtBytes, fmtDate, fmtDateFull, fmtNum } from '../lib/api.jsx';
import { Badge, BarChart, Button, Card, Empty, Field, Modal, Progress, Spinner, StatCard, StatusBadge, inputCls, useToast } from '../lib/ui.jsx';

const TABS = [
  ['overview', '总览', Activity], ['users', '用户', Users], ['knowledge', '知识库', BookOpenText],
  ['documents', '文档', FileText], ['tasks', '任务队列', Wrench], ['ai-usage', 'AI 用量与成本', Coins],
  ['logs', '审计日志', ScrollText], ['models', '模型管理', Bot], ['prompts', 'Prompt 管理', Cpu],
];

function LoadError({ message, onRetry }) {
  return <Card className="text-center"><div className="text-sm text-cinnabar mb-3" role="alert">{message}</div><Button variant="outline" onClick={onRetry}>重试</Button></Card>;
}

export default function Admin() {
  const loc = useLocation();
  const tab = loc.pathname.split('/admin/')[1]?.split('/')[0] || 'overview';
  return (
    <div className="h-full flex flex-col">
      <div className="border-b border-line bg-paper-card/70 px-6 pt-5">
        <div className="max-w-7xl mx-auto">
          <div className="font-mono text-[11px] text-ink-faint tracking-[0.2em] mb-1">ADMIN CONSOLE · 管理后台</div>
          <h1 className="font-display font-black text-[22px] flex items-center gap-2"><ShieldAlert size={20} className="text-cinnabar" />系统管理</h1>
          <div className="flex gap-1 mt-3.5 overflow-x-auto">
            {TABS.map(([k, l, Icon]) => (
              <Link key={k} to={`/admin/${k}`} className={`flex items-center gap-1.5 px-3 py-2 text-[12.5px] whitespace-nowrap rounded-t-lg border-b-2 transition-colors ${tab === k ? 'border-cinnabar text-cinnabar font-medium bg-cinnabar/5' : 'border-transparent text-ink-soft hover:text-ink'}`}>
                <Icon size={13} />{l}
              </Link>
            ))}
          </div>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-7xl mx-auto px-6 py-5 pb-10">
          {tab === 'overview' && <Overview />}
          {tab === 'users' && <UsersTab />}
          {tab === 'knowledge' && <KbTab />}
          {tab === 'documents' && <DocsTab />}
          {tab === 'tasks' && <TasksTab />}
          {tab === 'ai-usage' && <UsageTab />}
          {tab === 'logs' && <LogsTab />}
          {tab === 'models' && <ModelsTab />}
          {tab === 'prompts' && <PromptsTab />}
        </div>
      </div>
    </div>
  );
}

/* ================= 总览 ================= */
function Overview() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    return api('/admin/dashboard').then(setD).catch(e => setError(e.message || '概览加载失败'));
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  if (error && !d) return <LoadError message={error} onRetry={load} />;
  if (!d) return <Spinner />;
  const s = d.stats;
  return (
    <div className="space-y-4">
      <div className="text-[12px] text-ink-faint font-mono">今日：{new Date().toLocaleDateString('zh-CN')}</div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="用户总数" value={fmtNum(s.users)} sub={`今日新增 ${s.users_today}`} icon={Users} />
        <StatCard label="知识库" value={fmtNum(s.kbs)} icon={BookOpenText} />
        <StatCard label="文档" value={fmtNum(s.documents)} sub={fmtBytes(s.storage_bytes)} icon={FileText} />
        <StatCard label="Chunks / 向量" value={fmtNum(s.chunks)} sub={`${fmtNum(s.vectors)} 已索引`} icon={Boxes} accent="text-jade" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="今日 AI 请求" value={fmtNum(s.ai_requests_today)} icon={Cpu} accent="text-gold" />
        <StatCard label="今日 Input Tokens" value={fmtNum(s.input_tokens_today)} icon={BarChart3} />
        <StatCard label="今日 Output Tokens" value={fmtNum(s.output_tokens_today)} icon={BarChart3} />
        <StatCard label="今日预计费用" value={`$${s.cost_today.toFixed(4)}`} icon={Coins} accent="text-cinnabar" />
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <h3 className="font-display font-bold text-[14px] mb-3">近 14 天 AI 请求量</h3>
          <BarChart data={d.trend} valueKey="requests" labelKey="date" format={v => fmtNum(v) + ' 次'} />
        </Card>
        <Card>
          <h3 className="font-display font-bold text-[14px] mb-3">进行中的任务</h3>
          {d.runningTasks.length ? d.runningTasks.map(t => (
            <div key={t.id} className="flex items-center gap-2.5 py-1.5 text-[12.5px]">
              <StatusBadge status={t.status} /><span className="truncate flex-1">{t.doc_name}</span>
              <span className="font-mono text-[11px] text-ink-faint">{t.stage} {t.progress}%</span>
            </div>
          )) : <div className="text-[12.5px] text-ink-faint py-4 text-center">队列为空，所有任务已完成 ✓</div>}
          <h3 className="font-display font-bold text-[14px] mt-4 mb-2">最近注册用户</h3>
          {d.recentUsers.map(u => (
            <div key={u.id} className="flex items-center gap-2 py-1 text-[12.5px]">
              <span className="font-medium">{u.name || u.email}</span>
              <span className="text-ink-faint text-[11px]">{u.email}</span>
              <Badge tone={u.role === 'admin' ? 'ink' : 'neutral'} className="ml-auto">{u.role}</Badge>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

/* ================= 用户 ================= */
function UsersTab() {
  const toast = useToast();
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const load = () => { setError(''); return api(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(d => setList(d.list)).catch(e => setError(e.message || '用户加载失败')); };
  useEffect(() => { load(); }, [q]);
  const act = async (u, patch) => {
    try { await api(`/admin/users/${u.id}`, { method: 'PUT', body: patch }); toast('已更新', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  if (error && !list) return <LoadError message={error} onRetry={load} />;
  if (!list) return <Spinner />;
  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <input className={`${inputCls} !w-64`} placeholder="搜索邮箱 / 姓名…" value={q} onChange={e => setQ(e.target.value)} />
        <span className="text-[12px] text-ink-faint">{list.length} 位用户</span>
      </div>
      <Card pad={false} className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-left text-[11px] text-ink-faint border-b border-line">
            {['用户', '角色', '状态', '邮箱验证', '知识库', 'AI 请求', '注册时间', '操作'].map(h => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}
          </tr></thead>
          <tbody>
            {list.map(u => (
              <tr key={u.id} className="border-b border-line/60 last:border-0 hover:bg-paper-deep/40">
                <td className="px-4 py-2.5"><div className="font-medium">{u.name || '—'}</div><div className="text-[11px] text-ink-faint">{u.email}</div></td>
                <td className="px-4 py-2.5">
                  <select className="text-[11.5px] border border-line rounded bg-white/70 px-1.5 py-1" value={u.role} onChange={e => act(u, { role: e.target.value })}>
                    <option value="user">普通用户</option><option value="admin">管理员</option>
                  </select>
                </td>
                <td className="px-4 py-2.5"><StatusBadge status={u.status} /></td>
                <td className="px-4 py-2.5">{u.email_verified ? <Check size={13} className="text-jade" /> : <X size={13} className="text-cinnabar" />}</td>
                <td className="px-4 py-2.5 font-mono">{u.kb_count}</td>
                <td className="px-4 py-2.5 font-mono">{u.req_count}</td>
                <td className="px-4 py-2.5 text-[11px] text-ink-faint">{fmtDate(u.created_at)}</td>
                <td className="px-4 py-2.5">
                  <Button size="xs" variant={u.status === 'active' ? 'danger' : 'jade'} onClick={() => act(u, { status: u.status === 'active' ? 'disabled' : 'active' })}>
                    {u.status === 'active' ? '停用' : '启用'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

/* ================= 知识库 ================= */
function KbTab() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); return api('/admin/knowledge').then(d => setList(d.list)).catch(e => setError(e.message || '知识库加载失败')); };
  useEffect(() => { load(); }, []);
  if (error && !list) return <LoadError message={error} onRetry={load} />;
  if (!list) return <Spinner />;
  return (
    <Card pad={false} className="overflow-x-auto">
      <table className="w-full text-[12.5px]">
        <thead><tr className="text-left text-[11px] text-ink-faint border-b border-line">
          {['知识库', '所有者', '文档', 'Chunks', '问答次数', '创建时间'].map(h => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}
        </tr></thead>
        <tbody>
          {list.map(kb => (
            <tr key={kb.id} className="border-b border-line/60 last:border-0 hover:bg-paper-deep/40">
              <td className="px-4 py-2.5"><Link to={`/knowledge/${kb.id}`} className="font-medium hover:text-cinnabar">{kb.icon} {kb.name}</Link></td>
              <td className="px-4 py-2.5 text-ink-soft">{kb.owner_name || kb.owner_email}</td>
              <td className="px-4 py-2.5 font-mono">{kb.doc_count}</td>
              <td className="px-4 py-2.5 font-mono">{fmtNum(kb.chunk_count)}</td>
              <td className="px-4 py-2.5 font-mono">{kb.qa_count}</td>
              <td className="px-4 py-2.5 text-[11px] text-ink-faint">{fmtDate(kb.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/* ================= 文档 ================= */
function DocsTab() {
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const load = () => { setError(''); return api(`/admin/documents${filter ? `?status=${filter}` : ''}`).then(d => setList(d.list)).catch(e => setError(e.message || '文档加载失败')); };
  useEffect(() => { load(); }, [filter]);
  if (error && !list) return <LoadError message={error} onRetry={load} />;
  if (!list) return <Spinner />;
  return (
    <div>
      <div className="flex gap-1.5 mb-4">
        {[['', '全部'], ['processing', '处理中'], ['completed', '已入库'], ['failed', '失败']].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} className={`px-3 py-1.5 rounded-md text-[12px] border ${filter === v ? 'bg-ink text-paper border-ink' : 'bg-paper-card border-line text-ink-soft'}`}>{l}</button>
        ))}
      </div>
      <Card pad={false} className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-left text-[11px] text-ink-faint border-b border-line">
            {['文档', '知识库', '上报者', '状态', 'Chunks', '大小', '时间'].map(h => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}
          </tr></thead>
          <tbody>
            {list.map(d => (
              <tr key={d.id} className="border-b border-line/60 last:border-0 hover:bg-paper-deep/40">
                <td className="px-4 py-2.5 max-w-[260px]"><Link to={`/documents/${d.id}`} className="font-medium hover:text-cinnabar truncate block">{d.name}</Link>{d.error && <div className="text-[10.5px] text-cinnabar truncate">{d.error}</div>}</td>
                <td className="px-4 py-2.5">{d.kb_name}</td>
                <td className="px-4 py-2.5 text-[11px] text-ink-faint">{d.email}</td>
                <td className="px-4 py-2.5"><StatusBadge status={d.status} /></td>
                <td className="px-4 py-2.5 font-mono">{d.chunk_count}</td>
                <td className="px-4 py-2.5 font-mono text-[11px]">{d.size_bytes ? fmtBytes(d.size_bytes) : '—'}</td>
                <td className="px-4 py-2.5 text-[11px] text-ink-faint">{fmtDate(d.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
/* ================= 任务 ================= */
function TasksTab() {
  const toast = useToast();
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => { setError(''); return api(`/admin/tasks${filter ? `?status=${filter}` : ''}`).then(d => setList(d.list)).catch(e => setError(e.message || '任务加载失败')); }, [filter]);
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);
  const retry = async (t) => {
    try { await api(`/admin/tasks/${t.id}/retry`, { method: 'POST' }); toast('已重新入队', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  if (error && !list) return <LoadError message={error} onRetry={load} />;
  if (!list) return <Spinner />;
  return (
    <div>
      <div className="flex gap-1.5 mb-4">
        {[['', '全部'], ['pending', '排队'], ['running', '运行中'], ['completed', '完成'], ['failed', '失败']].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} className={`px-3 py-1.5 rounded-md text-[12px] border ${filter === v ? 'bg-ink text-paper border-ink' : 'bg-paper-card border-line text-ink-soft'}`}>{l}</button>
        ))}
        <Button variant="ghost" size="sm" icon={RotateCw} onClick={load} className="ml-auto">刷新</Button>
      </div>
      <div className="space-y-2">
        {list.map(t => (
          <div key={t.id} className="border border-line rounded-lg bg-paper-card px-4 py-3">
            <div className="flex items-center gap-3">
              <StatusBadge status={t.status} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium truncate">
                  {t.type === 'ingest' ? '解析 + 向量化' : t.type} <span className="text-ink-soft font-normal">《{t.doc_name}》</span>
                </div>
                <div className="text-[11px] text-ink-faint font-mono mt-0.5">
                  {t.status === 'completed' ? `✓ ${fmtDateFull(t.finished_at)}` : `${t.stage} · 尝试 ${t.attempts}/${t.max_attempts}`}
                  {t.error && <span className="text-cinnabar"> · {t.error.slice(0, 80)}</span>}
                </div>
              </div>
              {(t.status === 'running' || t.status === 'pending') && <div className="w-36"><Progress value={t.progress} /></div>}
              <span className="font-mono text-[11px] text-ink-faint w-10 text-right">{t.progress}%</span>
              {t.status === 'failed' && <Button size="xs" variant="outline" icon={RotateCw} onClick={() => retry(t)}>重试</Button>}
            </div>
          </div>
        ))}
        {!list.length && <Card><Empty icon={Wrench} title="没有任务" /></Card>}
      </div>
    </div>
  );
}

/* ================= 用量 ================= */
function UsageTab() {
  const [days, setDays] = useState(14);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); return api(`/admin/ai-usage?days=${days}`).then(setD).catch(e => setError(e.message || '用量加载失败')); };
  useEffect(() => { load(); }, [days]);
  if (error && !d) return <LoadError message={error} onRetry={load} />;
  if (!d) return <Spinner />;
  return (
    <div className="space-y-4">
      <div className="flex gap-1.5">
        {[7, 14, 30].map(n => <button key={n} onClick={() => setDays(n)} className={`px-3 py-1.5 rounded-md text-[12px] border ${days === n ? 'bg-ink text-paper border-ink' : 'bg-paper-card border-line text-ink-soft'}`}>近 {n} 天</button>)}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="总请求" value={fmtNum(d.totals.requests)} icon={Cpu} />
        <StatCard label="Input Tokens" value={fmtNum(d.totals.input)} icon={BarChart3} />
        <StatCard label="Output Tokens" value={fmtNum(d.totals.output)} icon={BarChart3} />
        <StatCard label="预计总费用" value={`$${d.totals.cost.toFixed(4)}`} icon={Coins} accent="text-cinnabar" />
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card><h3 className="font-display font-bold text-[14px] mb-3">每日 Token 消耗</h3>
          <BarChart data={d.daily.map(x => ({ ...x, total: x.input_tokens + x.output_tokens }))} valueKey="total" labelKey="date" color="#2f6d5e" format={v => fmtNum(v)} />
        </Card>
        <Card><h3 className="font-display font-bold text-[14px] mb-3">每日费用（USD）</h3>
          <BarChart data={d.daily} valueKey="cost" labelKey="date" color="#b02a1f" format={v => '$' + Number(v).toFixed(4)} />
        </Card>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card pad={false}>
          <h3 className="font-display font-bold text-[14px] px-5 pt-4 pb-2">按模型 / 类型</h3>
          <table className="w-full text-[12px]">
            <thead><tr className="text-left text-[10.5px] text-ink-faint border-b border-line"><th className="px-5 py-2">模型</th><th>类型</th><th>请求</th><th>Tokens</th><th>费用</th></tr></thead>
            <tbody>{d.byModel.map((m, i) => (
              <tr key={i} className="border-b border-line/50 last:border-0">
                <td className="px-5 py-2 font-medium">{m.model}</td><td><Badge tone={m.kind === 'chat' ? 'gold' : 'green'}>{m.kind}</Badge></td>
                <td className="font-mono">{fmtNum(m.req)}</td><td className="font-mono">{fmtNum((m.it || 0) + (m.ot || 0))}</td><td className="font-mono">${(m.cost || 0).toFixed(4)}</td>
              </tr>))}
            </tbody>
          </table>
        </Card>
        <Card pad={false}>
          <h3 className="font-display font-bold text-[14px] px-5 pt-4 pb-2">最近请求</h3>
          <div className="max-h-72 overflow-y-auto">
            {d.recent.map(r => (
              <div key={r.id} className="flex items-center gap-2 px-5 py-2 border-b border-line/50 last:border-0 text-[11.5px]">
                <Badge tone={r.kind === 'chat' ? 'gold' : 'green'}>{r.kind}</Badge>
                <span className="text-ink-soft">{r.model_name || '演示'}</span>
                <span className="text-ink-faint">{r.email || '匿名'}</span>
                <span className="ml-auto font-mono text-ink-faint">{fmtNum(r.total_tokens)} tok · {r.latency_ms}ms</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

/* ================= 日志 ================= */
function LogsTab() {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); return api('/admin/logs?limit=200').then(d => setList(d.list)).catch(e => setError(e.message || '日志加载失败')); };
  useEffect(() => { load(); }, []);
  if (error && !list) return <LoadError message={error} onRetry={load} />;
  if (!list) return <Spinner />;
  return (
    <Card pad={false}>
      <table className="w-full text-[12px]">
        <thead><tr className="text-left text-[11px] text-ink-faint border-b border-line">
          {['时间', '用户', '操作', '目标', 'IP'].map(h => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}
        </tr></thead>
        <tbody>
          {list.map(l => (
            <tr key={l.id} className="border-b border-line/50 last:border-0 hover:bg-paper-deep/40">
              <td className="px-4 py-2 font-mono text-[11px] text-ink-faint whitespace-nowrap">{fmtDateFull(l.created_at)}</td>
              <td className="px-4 py-2">{l.email || '—'}</td>
              <td className="px-4 py-2"><Badge tone={/delete|reset|revoke|disable/.test(l.action) ? 'red' : /create|register|login/.test(l.action) ? 'green' : 'neutral'}>{l.action}</Badge></td>
              <td className="px-4 py-2 text-ink-faint font-mono text-[11px]">{l.target_type}{l.target_id ? `:${l.target_id.slice(0, 12)}` : ''}</td>
              <td className="px-4 py-2 font-mono text-[11px] text-ink-faint">{l.ip || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
/* ================= 模型 ================= */
const PROVIDERS = [['demo', '内置演示'], ['openai', 'OpenAI'], ['deepseek', 'DeepSeek'], ['anthropic', 'Anthropic'], ['gemini', 'Gemini'], ['ollama', 'Ollama']];
function ModelsTab() {
  const toast = useToast();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null | {} | model
  const load = () => api('/manage/models').then(d => { setError(''); setList(d.list); }).catch(e => setError(e.message || '模型加载失败'));
  useEffect(() => { load(); }, []);

  const save = async (form) => {
    try {
      if (form.id) await api(`/manage/models/${form.id}`, { method: 'PUT', body: form });
      else await api('/manage/models', { method: 'POST', body: form });
      toast('已保存', 'success'); setEditing(null); load();
    } catch (e) { toast(e.message, 'error'); }
  };
  const test = async (m) => {
    try { toast('正在测试连接…'); const d = await api(`/manage/models/${m.id}/test`, { method: 'POST' }); toast(d.message, d.ok ? 'success' : 'error'); }
    catch (e) { toast(e.message, 'error'); }
  };
  const del = async (m) => {
    if (!window.confirm(`删除模型「${m.name}」？`)) return;
    try { await api(`/manage/models/${m.id}`, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, 'error'); }
  };
  const setDefault = async (m) => { try { await api(`/manage/models/${m.id}`, { method: 'PUT', body: { is_default: true } }); toast('已设为默认', 'success'); load(); } catch (e) { toast(e.message, 'error'); } };

  if (!list) return error ? <Card className="text-center"><div className="text-sm text-cinnabar mb-3">{error}</div><Button variant="outline" onClick={load}>重试</Button></Card> : <Spinner />;
  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center mb-4">
        <p className="text-[12.5px] text-ink-soft">配置对话 / 嵌入模型。未填 API Key 时自动回落到内置演示实现。</p>
        <Button size="sm" icon={Plus} onClick={() => setEditing({ kind: 'chat', provider: 'openai', base_url: 'https://api.openai.com/v1' })}>添加模型</Button>
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        {list.map(m => (
          <Card key={m.id} className="!p-4">
            <div className="flex items-center gap-2">
              <Bot size={16} className={m.kind === 'chat' ? 'text-gold' : 'text-jade'} />
              <span className="font-medium text-[13.5px]">{m.name}</span>
              <Badge tone={m.kind === 'chat' ? 'gold' : 'green'}>{m.kind}</Badge>
              {m.is_default ? <Badge tone="ink">默认</Badge> : null}
              {!m.is_active && <Badge tone="neutral">停用</Badge>}
            </div>
            <div className="text-[11.5px] text-ink-faint font-mono mt-2 space-y-0.5">
              <div>{PROVIDERS.find(p => p[0] === m.provider)?.[1]} · {m.model_name}</div>
              {m.base_url && <div className="truncate">base: {m.base_url}</div>}
              <div>temp {m.temperature} · max {m.max_tokens} · top_k {m.top_k} · chunk {m.chunk_size}/{m.chunk_overlap}</div>
              <div>计费 ${m.input_price}/M in · ${m.output_price}/M out {m.has_key ? `· key ${m.api_key_masked}` : '· 未配密钥（演示模式）'}</div>
            </div>
            <div className="flex gap-1.5 mt-3 flex-wrap">
              <Button size="xs" variant="outline" icon={Plug} onClick={() => test(m)}>测试连接</Button>
              <Button size="xs" variant="outline" onClick={() => setEditing(m)}>编辑</Button>
              {!m.is_default && m.is_active ? <Button size="xs" variant="ghost" onClick={() => setDefault(m)}>设为默认</Button> : null}
              <Button size="xs" variant="ghost" onClick={async () => { try { await api(`/manage/models/${m.id}`, { method: 'PUT', body: { is_active: !m.is_active } }); load(); } catch (e) { toast(e.message, 'error'); } }}>{m.is_active ? '停用' : '启用'}</Button>
              <Button size="xs" variant="danger" onClick={() => del(m)}>删除</Button>
            </div>
          </Card>
        ))}
      </div>
      {editing && <ModelModal model={editing} onClose={() => setEditing(null)} onSave={save} />}
    </div>
  );
}

function ModelModal({ model, onClose, onSave }) {
  const [f, setF] = useState({ ...model });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  return (
    <Modal open onClose={onClose} title={model.id ? '编辑模型' : '添加模型'} width="max-w-xl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <Field label="显示名称"><input className={inputCls} value={f.name || ''} onChange={e => set('name', e.target.value)} /></Field>
        <Field label="类型">
          <select className={inputCls} value={f.kind} onChange={e => set('kind', e.target.value)}>
            <option value="chat">对话 (chat)</option><option value="embedding">嵌入 (embedding)</option>
          </select>
        </Field>
        <Field label="供应商">
          <select className={inputCls} value={f.provider} onChange={e => set('provider', e.target.value)}>
            {PROVIDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="模型标识"><input className={inputCls} placeholder="gpt-5.x / deepseek-chat" value={f.model_name || ''} onChange={e => set('model_name', e.target.value)} /></Field>
        <Field label="Base URL"><input className={inputCls} placeholder="https://api.openai.com/v1" value={f.base_url || ''} onChange={e => set('base_url', e.target.value)} /></Field>
        <Field label="API Key" hint="留空保持不变"><input className={inputCls} type="password" placeholder={model.id ? '••••••••' : 'sk-…'} value={f.api_key || ''} onChange={e => set('api_key', e.target.value)} /></Field>
        <Field label="Temperature"><input className={inputCls} type="number" step="0.1" min="0" max="2" value={f.temperature ?? 0.7} onChange={e => set('temperature', +e.target.value)} /></Field>
        <Field label="Max Tokens"><input className={inputCls} type="number" value={f.max_tokens ?? 2048} onChange={e => set('max_tokens', +e.target.value)} /></Field>
        <Field label="Top K（检索返回）"><input className={inputCls} type="number" value={f.top_k ?? 5} onChange={e => set('top_k', +e.target.value)} /></Field>
        <Field label="定价 $/M tokens" hint="输入 / 输出"><input className={inputCls} value={`${f.input_price ?? 0} / ${f.output_price ?? 0}`} onChange={e => { const [a, b] = e.target.value.split('/'); set('input_price', +(a || 0)); set('output_price', +(b || 0)); }} /></Field>
        <Field label="Chunk Size"><input className={inputCls} type="number" value={f.chunk_size ?? 400} onChange={e => set('chunk_size', +e.target.value)} /></Field>
        <Field label="Chunk Overlap"><input className={inputCls} type="number" value={f.chunk_overlap ?? 60} onChange={e => set('chunk_overlap', +e.target.value)} /></Field>
      </div>
      <div className="flex justify-end gap-2 mt-5">
        <Button variant="ghost" onClick={onClose}>取消</Button>
        <Button onClick={() => onSave(f)} disabled={!f.name || !f.model_name || f.provider !== 'demo' && !f.base_url}>保存</Button>
      </div>
    </Modal>
  );
}

/* ================= Prompts ================= */
function PromptsTab() {
  const toast = useToast();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [sel, setSel] = useState(null);
  const [draft, setDraft] = useState('');
  const [versions, setVersions] = useState([]);
  const load = () => { setError(''); return api('/manage/prompts').then(d => setList(d.list)).catch(e => setError(e.message || 'Prompt 加载失败')); };
  useEffect(() => { load(); }, []);
  const open = async (p) => {
    setSel(p); setDraft(p.content);
    api(`/manage/prompts/${p.id}/versions`).then(d => setVersions(d.versions)).catch(() => {});
  };
  const save = async () => {
    try { await api(`/manage/prompts/${sel.id}`, { method: 'PUT', body: { content: draft } }); toast('已保存为新版本', 'success'); open(sel); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  if (error && !list) return <LoadError message={error} onRetry={load} />;
  if (!list) return <Spinner />;
  return (
    <div className="grid md:grid-cols-[280px_1fr] gap-4">
      <div className="space-y-1.5">
        {list.map(p => (
          <button key={p.id} onClick={() => open(p)} className={`w-full text-left rounded-lg border px-3.5 py-2.5 transition-colors ${sel?.id === p.id ? 'border-cinnabar bg-cinnabar/5' : 'border-line bg-paper-card hover:border-ink-faint'}`}>
            <div className="text-[13px] font-medium flex items-center gap-2">{p.name}<Badge tone="neutral" className="ml-auto">v{p.version}</Badge></div>
            <div className="text-[11px] text-ink-faint mt-0.5 font-mono">{p.key}</div>
          </button>
        ))}
      </div>
      {!sel ? <Card><Empty icon={Cpu} title="选择左侧模板进行编辑" desc="支持 {{变量}} 占位符：{{date}} {{question}} {{content}} {{mode}}" /></Card> : (
        <div className="space-y-3 min-w-0">
          <Card>
            <div className="flex items-center justify-between mb-2">
              <div>
                <div className="font-display font-bold text-[15px]">{sel.name}</div>
                <div className="text-[11.5px] text-ink-faint mt-0.5">{sel.description}</div>
              </div>
              <Button size="sm" onClick={save}>保存为新版本</Button>
            </div>
            <textarea className={`${inputCls} font-mono !text-[12.5px] leading-relaxed`} rows={14} value={draft} onChange={e => setDraft(e.target.value)} />
          </Card>
          <Card pad={false}>
            <div className="px-4 pt-3 pb-1 text-[12.5px] font-medium text-ink-soft">版本历史（{versions.length}）</div>
            <div className="max-h-44 overflow-y-auto">
              {versions.map(v => (
                <div key={v.id} className="px-4 py-2 border-b border-line/50 last:border-0 text-[11.5px] flex gap-2">
                  <Badge tone="neutral">v{v.version}</Badge>
                  <span className="text-ink-faint">{fmtDateFull(v.created_at)} · {v.created_by || 'system'} · {v.note || '更新'}</span>
                  <button className="ml-auto text-cinnabar hover:underline" onClick={() => setDraft(v.content)}>载入此版本</button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
