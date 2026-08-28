// 可复用对话面板：会话列表 + SSE 流式消息 + 引用来源 + 重新生成/复制
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, BookOpenText, Check, Copy, FileText, Loader2, MessagesSquare, Pencil, Plus, RefreshCw, Search, SlidersHorizontal, Sparkles, Square, Trash2, TriangleAlert } from 'lucide-react';
import { api, streamPost, fmtDate } from '../lib/api.jsx';
import { useToast, Button } from '../lib/ui.jsx';
import Markdown from '../lib/Markdown.jsx';

const MODES = { rag: '知识库模式', plain: '普通模式', hybrid: '混合模式' };

export default function ChatPanel({ kb = null, docScope = null, className = '', initialConvId = null }) {
  const toast = useToast();
  const kbId = kb?.id || null;
  const [convs, setConvs] = useState([]);
  const [convId, setConvId] = useState(null);
  const [conv, setConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState('rag');
  const [modelId, setModelId] = useState('');
  const [models, setModels] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [phase, setPhase] = useState(''); // searching | generating
  const [warning, setWarning] = useState('');
  const [loadError, setLoadError] = useState('');
  const [menuFor, setMenuFor] = useState(null);
  const abortCtrlRef = useRef(null);
  const bottomRef = useRef(null);
  const convRequestRef = useRef(0);
  const convListRequestRef = useRef(0);

  const loadModels = useCallback(async () => {
    try {
      const cfg = await api('/manage/config');
      setModels(cfg.chat_models);
      setModelId(cfg.chat_models[0]?.id || '');
    } catch (e) { setLoadError(e.message || '模型配置加载失败'); }
  }, []);

  const loadConvs = useCallback(async (selectFirst = true) => {
    const requestId = ++convListRequestRef.current;
    setLoadingConvs(true);
    try {
      const data = await api(`/chat/conversations?kb_id=${kbId || 'none'}`);
      if (requestId !== convListRequestRef.current) return;
      setConvs(data.list);
      if (selectFirst && data.list.length) {
        // 避免依赖 convId 导致无限循环，仅当当前无选中时选首个
        setConvId(prev => prev || data.list[0].id);
      }
    } catch (e) { if (requestId === convListRequestRef.current) setLoadError(e.message || '会话加载失败'); }
    if (requestId === convListRequestRef.current) setLoadingConvs(false);
  }, [kbId]);

  useEffect(() => { loadModels(); }, [loadModels]);
  useEffect(() => { setConvId(null); loadConvs(); }, [kbId]);
  useEffect(() => { if (initialConvId) setConvId(initialConvId); }, [initialConvId]);
  useEffect(() => {
    const requestId = ++convRequestRef.current;
    if (!convId) { setConv(null); setMessages([]); return undefined; }
    api(`/chat/conversations/${convId}`).then(data => {
      if (requestId !== convRequestRef.current) return;
      setConv(data.conversation); setMessages(data.messages); setMode(data.conversation.mode);
      if (data.conversation.model_id) setModelId(data.conversation.model_id);
    }).catch(e => { if (requestId === convRequestRef.current) toast(e.message, 'error'); });
    return () => {};
  }, [convId, toast]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length, messages[messages.length - 1]?.content]);
  // 清理未完成的流
  useEffect(() => () => { abortCtrlRef.current?.abort(); }, []);

  async function newConv() {
    try {
      const data = await api('/chat/conversations', { method: 'POST', body: { kb_id: kbId, mode: docScope ? 'rag' : mode } });
      setConvs(c => [data.conversation, ...c]);
      setConvId(data.conversation.id);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function send(question, regenMsgId = null) {
    let id = convId;
    if (!id) {
      const data = await api('/chat/conversations', { method: 'POST', body: { kb_id: kbId, mode } });
      id = data.conversation.id; setConvId(id); setConvs(c => [data.conversation, ...c]);
    }
    const userText = regenMsgId ? '' : question;
    if (!regenMsgId) {
      setMessages(m => [...m, { id: 'tmp-u', role: 'user', content: question, status: 'done', sources: [], meta: {} }]);
      setInput('');
    } else {
      setMessages(m => m.filter(x => x.id !== regenMsgId));
    }
    setStreaming(true); setWarning(''); setPhase('searching');
    const ctrl = new AbortController();
    abortCtrlRef.current = ctrl;
    const asstId = 'tmp-a';
    let sources = [];
    try {
      await streamPost(`/chat/conversations/${id}/messages`, {
        question: userText, regenerate_message_id: regenMsgId || undefined,
        document_id: docScope?.id, model_id: modelId, mode: docScope ? 'rag' : mode,
      }, (ev, data) => {
        if (ctrl.signal.aborted) return;
        if (ev === 'sources') { sources = data.sources; setPhase('generating'); }
        if (ev === 'warning') setWarning(data.text);
        if (ev === 'message_id') {
          setMessages(m => [...m.map(x => x.id === asstId ? { ...x, id: data.id } : x), ...(m.some(x => x.id === asstId) ? [] : [{ id: data.id, role: 'assistant', content: '', status: 'streaming', sources, meta: {} }])].filter((x, i, arr) => arr.findIndex(y => y.id === x.id) === i));
        }
        if (ev === 'delta') {
          setMessages(m => {
            const i = m.findIndex(x => x.status === 'streaming' && x.role === 'assistant');
            if (i < 0) return [...m, { id: 'tmp-a2', role: 'assistant', content: data.content, status: 'streaming', sources, meta: {} }];
            const copy = [...m]; copy[i] = { ...copy[i], content: copy[i].content + data.content, sources: sources.length ? sources : copy[i].sources };
            return copy;
          });
        }
        if (ev === 'done') {
          setMessages(m => m.map(x => x.status === 'streaming' ? { ...x, status: 'done' } : x));
          loadConvs(false);
        }
        if (ev === 'error') { toast(data.message, 'error'); setMessages(m => m.map(x => x.status === 'streaming' ? { ...x, status: 'error', content: x.content || ('生成失败：' + data.message) } : x)); }
      }, { signal: ctrl.signal });
    } catch (e) {
      if (e.name !== 'AbortError') toast(e.message, 'error');
    }
    if (!ctrl.signal.aborted) { setStreaming(false); setPhase(''); }
  }

  const stop = () => { abortCtrlRef.current?.abort(); setStreaming(false); setPhase(''); setMessages(m => m.map(x => x.status === 'streaming' ? { ...x, status: 'done' } : x)); };

  async function act(id, action) {
    setMenuFor(null);
    try {
      if (action === 'delete') { await api(`/chat/conversations/${id}`, { method: 'DELETE' }); if (convId === id) setConvId(null); loadConvs(false); }
      if (action === 'pin') { await api(`/chat/conversations/${id}`, { method: 'PUT', body: { pinned: !convs.find(c => c.id === id)?.pinned } }); loadConvs(false); }
      if (action === 'rename') {
        const t = window.prompt('新标题', convs.find(c => c.id === id)?.title);
        if (t) { await api(`/chat/conversations/${id}`, { method: 'PUT', body: { title: t } }); loadConvs(false); }
      }
    } catch (e) { toast(e.message, 'error'); }
  }

  return (
    <div className={`flex h-full min-h-0 rounded-xl border border-line overflow-hidden bg-paper-card ${className}`}>
      {/* 会话列表 */}
      <div className="w-[218px] max-md:w-[176px] shrink-0 border-r border-line bg-paper-deep/40 flex flex-col">
        <div className="p-2.5 border-b border-line">
          <Button size="sm" className="w-full" icon={Plus} onClick={newConv}>新对话</Button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {loadError && <div className="p-3 text-xs text-cinnabar" role="alert">{loadError}<button className="block mt-2 underline" onClick={() => { setLoadError(''); loadConvs(); loadModels(); }}>重试</button></div>}
          {loadingConvs && <div className="text-xs text-ink-faint p-3">加载中…</div>}
          {!loadingConvs && !convs.length && (
            <div className="text-center text-xs text-ink-faint pt-10 px-3 leading-relaxed">还没有对话<br />点击上方「新对话」开始</div>
          )}
          {convs.map(c => (
            <div key={c.id} role="button" tabIndex={0} aria-label={`打开会话：${c.title}`} aria-current={convId === c.id ? 'true' : undefined} className={`group relative rounded-lg cursor-pointer px-2.5 py-2 transition-colors ${convId === c.id ? 'bg-paper-card border border-line shadow-sm' : 'hover:bg-paper-card/70 border border-transparent'}`} onClick={() => setConvId(c.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setConvId(c.id); } }}>
              <div className="text-[13px] font-medium truncate pr-5">{c.pinned ? '📌 ' : ''}{c.title}</div>
              <div className="text-[10.5px] text-ink-faint mt-0.5 flex items-center gap-1.5">
                <span>{MODES[c.mode] || c.mode}</span><span>·</span><span>{fmtDate(c.updated_at)}</span>
              </div>
              <button aria-label={`打开“${c.title}”操作菜单`} title="会话操作" className="absolute right-1.5 top-1.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 text-ink-faint hover:text-ink" onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === c.id ? null : c.id); }}><SlidersHorizontal size={12} /></button>
              {menuFor === c.id && (
                <div role="menu" aria-label="会话操作" className="absolute right-1 top-7 z-20 bg-paper-card border border-line rounded-md shadow-lg py-1 fade-up w-24" onClick={e => e.stopPropagation()}>
                  <button type="button" role="menuitem" className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-paper-deep flex items-center gap-1.5" onClick={() => act(c.id, 'rename')}><Pencil size={11} />重命名</button>
                  <button type="button" role="menuitem" className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-paper-deep flex items-center gap-1.5" onClick={() => act(c.id, 'pin')}><MessagesSquare size={11} />{c.pinned ? '取消置顶' : '置顶'}</button>
                  <button type="button" role="menuitem" className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-paper-deep flex items-center gap-1.5 text-cinnabar" onClick={() => act(c.id, 'delete')}><Trash2 size={11} />删除</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 消息区 */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 border-b border-line bg-paper-card/80">
          <div className="flex items-center gap-2 min-w-0">
            {docScope ? <><FileText size={14} className="text-cinnabar shrink-0" /><span className="text-[13px] font-medium truncate">只问这个文档：{docScope.name}</span></>
              : kb ? <><span className="text-base">{kb.icon}</span><span className="text-[13px] font-medium truncate">{kb.name}</span></>
              : <><Sparkles size={14} className="text-gold shrink-0" /><span className="text-[13px] font-medium">全局助手</span></>}
            {conv && <span className="text-xs text-ink-faint truncate">/ {conv.title}</span>}
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0 w-full sm:w-auto">
            <select aria-label="选择对话模型" className="text-xs border border-line rounded-md bg-white/70 px-2 py-1.5 max-w-[130px] sm:max-w-[150px]" value={modelId} onChange={e => setModelId(e.target.value)}>
              {models.map(m => <option key={m.id} value={m.id}>{m.name}{m.configured ? '' : '（演示）'}</option>)}
            </select>
            {!docScope && (
              <select aria-label="选择对话模式" className="text-xs border border-line rounded-md bg-white/70 px-2 py-1.5" value={mode} onChange={e => { setMode(e.target.value); if (convId) api(`/chat/conversations/${convId}`, { method: 'PUT', body: { mode: e.target.value } }).catch(() => {}); }}>
                {Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          {!messages.length && !streaming && (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <div className="seal text-lg font-black px-2 py-2.5 mb-4">書閣</div>
              <div className="font-display font-bold text-lg">向知识库提问</div>
              <div className="text-[13px] text-ink-faint mt-1.5 max-w-md leading-relaxed">
                系统将执行 Vector + 全文混合检索并重排序，再以流式方式作答，所有结论附引用来源。
              </div>
              <div className="mt-6 grid grid-cols-1 gap-2 w-full max-w-md">
                {['曹操在官渡之战采用了什么策略？', '前端项目如何做灰度发布与回滚？', '独立游戏团队应该如何分配研发预算？'].map(q => (
                  <button key={q} onClick={() => send(q)} className="text-left text-[13px] px-3.5 py-2.5 rounded-lg border border-line bg-white/50 hover:border-cinnabar/40 hover:bg-cinnabar/5 transition-colors flex items-center gap-2">
                    <Search size={13} className="text-ink-faint shrink-0" />{q}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="max-w-3xl mx-auto space-y-5">
            {warning && (
              <div className="fade-up flex items-start gap-2 rounded-lg border border-gold/40 bg-gold/10 px-3.5 py-2.5 text-[12.5px] text-[#7a5c1d]">
                <TriangleAlert size={14} className="mt-0.5 shrink-0" />{warning}
              </div>
            )}
            {messages.map(m => <Message key={m.id} m={m} streaming={streaming} onRegenerate={() => send(null, m.id)} />)}
            {streaming && phase === 'searching' && (
              <div className="flex items-center gap-2 text-[13px] text-ink-faint"><Loader2 size={14} className="spin text-cinnabar" />正在检索知识库…</div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* 输入区 */}
        <div className="border-t border-line p-3 bg-paper-card">
          <div className="max-w-3xl mx-auto">
            <div className="flex items-end gap-2 rounded-xl border border-line bg-white/70 px-3 py-2 focus-within:border-cinnabar/50 transition-colors">
            <textarea aria-label="输入问题"
                rows={2} value={input} placeholder={docScope ? `针对《${docScope.name}》提问…` : '输入问题，Enter 发送 / Shift+Enter 换行'}
                className="flex-1 bg-transparent resize-none text-sm leading-relaxed outline-none placeholder:text-ink-faint max-h-40"
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!streaming && input.trim()) send(input.trim()); } }}
              />
              {streaming
                ? <Button variant="outline" size="sm" icon={Square} onClick={stop}>停止</Button>
                : <Button size="sm" icon={ArrowUp} disabled={!input.trim()} onClick={() => send(input.trim())}>发送</Button>}
            </div>
            <div className="text-[10.5px] text-ink-faint mt-1.5 text-center">
              {mode === 'plain' && !docScope ? '普通模式不使用知识库检索' : '回答由检索结果生成，引用编号可点击查看原文出处'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Message({ m, onRegenerate }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const isUser = m.role === 'user';
  const copy = async () => { await navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500); toast('已复制到剪贴板', 'success'); };
  const jump = (rank) => document.getElementById(`src-${m.id}-${rank}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return (
    <div className="fade-up">
      <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
        <div className={`group max-w-[88%] ${isUser ? '' : 'w-full'}`}>
          <div className={`rounded-xl px-4 py-3 ${isUser ? 'bg-ink text-paper rounded-br-sm' : 'bg-paper-deep/50 border border-line rounded-bl-sm'}`}>
            <Markdown content={m.content} onRefClick={jump} className={m.status === 'streaming' ? 'cursor-blink' : ''} />
          </div>
          {!isUser && m.status !== 'streaming' && (
            <div className="flex items-center gap-1 mt-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
              <button className="p-1 rounded text-ink-faint hover:text-ink hover:bg-paper-deep" onClick={copy} title="复制">{copied ? <Check size={12} className="text-jade" /> : <Copy size={12} />}</button>
              <button className="p-1 rounded text-ink-faint hover:text-ink hover:bg-paper-deep" onClick={onRegenerate} title="重新生成"><RefreshCw size={12} /></button>
              {m.meta?.tokens && <span className="text-[10px] text-ink-faint font-mono ml-1">{m.meta.tokens.input}+{m.meta.tokens.output} tok · {m.meta.ms}ms</span>}
            </div>
          )}
        </div>
      </div>
      {!isUser && m.sources?.length > 0 && (
        <div className="mt-2 ml-1 space-y-1.5">
          <div className="text-[11px] text-ink-faint flex items-center gap-1.5"><BookOpenText size={11} />引用来源（{m.sources.length}）</div>
          <div className="grid gap-1.5">
            {m.sources.map(s => (
              <div key={s.rank} id={`src-${m.id}-${s.rank}`} className="flex items-start gap-2.5 rounded-lg border border-line bg-white/50 px-3 py-2 hover:border-cinnabar/40 transition-colors">
                <span className="sup-ref !static shrink-0 mt-0.5">{s.rank}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-medium flex items-center gap-1.5 flex-wrap">
                    <Link to={`/documents/${s.document_id}`} className="hover:text-cinnabar hover:underline underline-offset-2">{s.document_name}</Link>
                    {s.title_path && <span className="text-ink-faint font-normal">/ {s.title_path}</span>}
                    {s.page > 0 && <span className="text-ink-faint font-mono text-[10.5px]">第 {s.page} 页</span>}
                    {typeof s.score === 'number' && <span className="text-[10px] font-mono text-jade">score {s.score.toFixed(3)}</span>}
                  </div>
                  <div className="text-[11.5px] text-ink-soft mt-0.5 line-clamp-2">{s.snippet}</div>
                </div>
                <Link to={`/documents/${s.document_id}`} className="text-[11px] text-ink-faint hover:text-cinnabar shrink-0 mt-1">查看原文 →</Link>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
