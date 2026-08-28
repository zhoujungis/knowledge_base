// 共享 UI 组件库
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Check, File, FileArchive, FileCode, FileImage, FileSpreadsheet, FileText, Globe, Info, Link2, Loader2, X, Youtube } from 'lucide-react';

// ---------- Toast ----------
const ToastCtx = createContext(null);
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, type = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts(t => [...t, { id, message, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), type === 'error' ? 5200 : 3400);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 max-w-sm" role="status" aria-live="polite" aria-atomic="false">
        {toasts.map(t => (
          <div key={t.id} className={`fade-up flex items-start gap-2.5 rounded-lg border px-4 py-3 shadow-lg text-sm backdrop-blur bg-paper-card/95 ${
            t.type === 'error' ? 'border-cinnabar/40 text-cinnabar-deep' : t.type === 'success' ? 'border-jade/40 text-jade' : 'border-line text-ink'}`}>
            <span className="mt-0.5 shrink-0">
              {t.type === 'error' ? <AlertTriangle size={15} /> : t.type === 'success' ? <Check size={15} /> : <Info size={15} />}
            </span>
            <span className="leading-relaxed">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- 基础 ----------
export function Button({ children, variant = 'primary', size = 'md', icon: Icon, loading, className = '', type = 'button', ...props }) {
  const base = 'inline-flex items-center justify-center gap-1.5 font-medium rounded-md transition-all duration-150 disabled:opacity-45 disabled:cursor-not-allowed select-none whitespace-nowrap';
  const sizes = { xs: 'text-xs px-2 py-1', sm: 'text-[13px] px-3 py-1.5', md: 'text-sm px-4 py-2', lg: 'text-[15px] px-6 py-2.5' };
  const variants = {
    primary: 'bg-cinnabar text-[#f9f4e8] hover:bg-cinnabar-deep shadow-sm',
    ink: 'bg-ink text-paper hover:bg-night-soft shadow-sm',
    outline: 'border border-line bg-paper-card text-ink hover:border-ink-faint hover:bg-paper-deep/60',
    ghost: 'text-ink-soft hover:bg-paper-deep hover:text-ink',
    danger: 'bg-transparent text-cinnabar border border-cinnabar/30 hover:bg-cinnabar/10',
    jade: 'bg-jade text-[#f2f7f4] hover:brightness-110',
  };
  return (
    <button type={type} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props} disabled={props.disabled || loading}>
      {loading ? <Loader2 size={size === 'sm' || size === 'xs' ? 13 : 15} className="spin" /> : Icon ? <Icon size={size === 'sm' || size === 'xs' ? 13 : 15} /> : null}
      {children}
    </button>
  );
}

export function Card({ children, className = '', pad = true, style }) {
  return <div style={style} className={`bg-paper-card border border-line rounded-xl ${pad ? 'p-5' : ''} shadow-[0_1px_2px_rgba(28,23,16,0.05)] ${className}`}>{children}</div>;
}

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <div className="text-[13px] font-medium text-ink mb-1.5">{label}{hint && <span className="ml-2 text-xs text-ink-faint font-normal">{hint}</span>}</div>
      {children}
    </label>
  );
}
export const inputCls = 'w-full rounded-md border border-line bg-white/70 px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-cinnabar/50 transition-colors';

export function Modal({ open, onClose, title, children, width = 'max-w-lg' }) {
  const dialogRef = useRef(null);
  const previousFocus = useRef(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement;
    requestAnimationFrame(() => dialogRef.current?.querySelector('input, textarea, select, button')?.focus());
    const h = e => {
      if (e.key === 'Escape') { onCloseRef.current?.(); return; }
      if (e.key !== 'Tab') return;
      const focusable = [...dialogRef.current?.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])') || []];
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', h);
    return () => { window.removeEventListener('keydown', h); previousFocus.current?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={onClose}>
      <div className="absolute inset-0 bg-night/45 backdrop-blur-[2px]" />
      <div ref={dialogRef} tabIndex={-1} className={`fade-up relative w-full ${width} bg-paper-card border border-line rounded-xl shadow-2xl max-h-[86vh] flex flex-col`} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h3 id={titleId} className="font-display font-bold text-[15px]">{title}</h3>
          <button aria-label="关闭" title="关闭" onClick={onClose} className="text-ink-faint hover:text-ink transition-colors"><X size={17} /></button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className = '' }) {
  const tones = {
    neutral: 'bg-paper-deep text-ink-soft border-line',
    green: 'bg-jade/10 text-jade border-jade/25',
    red: 'bg-cinnabar/10 text-cinnabar border-cinnabar/25',
    gold: 'bg-gold/12 text-gold border-gold/30',
    ink: 'bg-ink text-paper border-ink',
  };
  return <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-medium leading-4 ${tones[tone]} ${className}`}>{children}</span>;
}

export function Progress({ value, tone = 'cinnabar' }) {
  const c = tone === 'jade' ? 'bg-jade' : tone === 'gold' ? 'bg-gold' : 'bg-cinnabar';
  return (
    <div role="progressbar" aria-label="处理进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(Math.min(100, Math.max(0, value)))} className="h-1.5 w-full rounded-full bg-paper-deep overflow-hidden">
      <div className={`h-full rounded-full ${c} transition-all duration-500 ${value < 100 && value > 0 ? 'bar-animated' : ''}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function Empty({ icon: Icon = FileText, title, desc, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 text-center">
      <div className="w-12 h-12 rounded-xl bg-paper-deep border border-line flex items-center justify-center mb-3 text-ink-faint"><Icon size={22} /></div>
      <div className="font-display font-bold text-[15px]">{title}</div>
      {desc && <div className="text-[13px] text-ink-faint mt-1 max-w-xs leading-relaxed">{desc}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Avatar({ name = '', src, size = 32, className = '' }) {
  const palette = ['#b02a1f', '#2f6d5e', '#a97e2f', '#4a5a78', '#7a4a68'];
  const color = palette[[...name].reduce((a, c) => a + c.codePointAt(0), 0) % palette.length];
  if (src) return <img src={src} alt={name} loading="lazy" referrerPolicy="no-referrer" style={{ width: size, height: size }} className={`rounded-full object-cover border border-line ${className}`} />;
  return (
    <div style={{ width: size, height: size, background: color, fontSize: size * 0.42 }}
      className={`rounded-full flex items-center justify-center text-white font-display font-bold shrink-0 ${className}`}>
      {(name || '?')[0]?.toUpperCase()}
    </div>
  );
}

// ---------- 文档图标 ----------
export function DocIcon({ type, size = 18 }) {
  if (/png|jpg|jpeg|webp|gif/.test(type || '')) return <FileImage size={size} className="text-jade" />;
  if (/xlsx|csv/.test(type || '')) return <FileSpreadsheet size={size} className="text-jade" />;
  if (/html|xml|json/.test(type || '')) return <FileCode size={size} className="text-gold" />;
  if (/pdf|docx?|txt|md|epub|pptx/.test(type || '')) return <FileText size={size} className="text-cinnabar" />;
  return <File size={size} className="text-ink-faint" />;
}
export function SourceIcon({ source, size = 14 }) {
  if (source === 'youtube') return <Youtube size={size} className="text-cinnabar" />;
  if (source === 'github') return <FileArchive size={size} className="text-ink" />;
  if (source !== 'file') return <Globe size={size} className="text-jade" />;
  return <Link2 size={size} className="text-ink-faint" />;
}

export function StatusBadge({ status }) {
  const map = {
    queued: ['排队中', 'neutral'], processing: ['处理中', 'gold'], completed: ['已入库', 'green'],
    failed: ['失败', 'red'], pending: ['排队中', 'neutral'], running: ['运行中', 'gold'],
    completed_task: ['完成', 'green'], active: ['正常', 'green'], disabled: ['停用', 'red'],
    streaming: ['生成中', 'gold'], done: ['完成', 'green'], error: ['错误', 'red'],
  };
  const [text, tone] = map[status] || [status, 'neutral'];
  return <Badge tone={tone}>{status === 'processing' || status === 'running' || status === 'streaming' ? <Loader2 size={10} className="spin" /> : null}{text}</Badge>;
}

export function Spinner({ text = '加载中…' }) {
  return <div className="flex items-center justify-center py-16 text-ink-faint text-sm gap-2"><Loader2 size={16} className="spin" />{text}</div>;
}

export function StatCard({ label, value, sub, icon: Icon, accent = 'text-ink' }) {
  return (
    <Card className="!p-4">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-xs text-ink-faint mb-1">{label}</div>
          <div className={`font-mono text-[22px] font-semibold leading-7 ${accent}`}>{value}</div>
          {sub && <div className="text-[11px] text-ink-faint mt-0.5">{sub}</div>}
        </div>
        {Icon && <div className="w-8 h-8 rounded-lg bg-paper-deep border border-line flex items-center justify-center text-ink-soft"><Icon size={15} /></div>}
      </div>
    </Card>
  );
}

// ---------- 简易 SVG 图表 ----------
export function BarChart({ data, valueKey, labelKey = 'label', color = '#b02a1f', height = 120, format = v => v }) {
  const max = Math.max(1, ...data.map(d => d[valueKey] ?? 0));
  return (
    <div className="flex items-end gap-[3px]" style={{ height }}>
      {data.map((d, i) => {
        const h = Math.max(2, ((d[valueKey] ?? 0) / max) * (height - 18));
        return (
          <div key={i} className="flex-1 flex flex-col items-center gap-1 group relative min-w-0">
            <div className="absolute -top-6 hidden group-hover:block text-[10px] font-mono bg-ink text-paper px-1.5 py-0.5 rounded whitespace-nowrap z-10">{format(d[valueKey] ?? 0)}</div>
            <div className="w-full rounded-t-[3px] transition-all group-hover:brightness-90" style={{ height: h, background: color, opacity: 0.55 + 0.45 * ((d[valueKey] ?? 0) / max) }} />
            {(data.length <= 16 || i % Math.ceil(data.length / 10) === 0) && <div className="text-[9px] text-ink-faint font-mono truncate w-full text-center">{d[labelKey]}</div>}
          </div>
        );
      })}
    </div>
  );
}
