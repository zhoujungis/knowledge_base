import { useEffect, useState } from 'react';
import { Bot, ScrollText, Settings2 } from 'lucide-react';
import { api } from '../lib/api.jsx';
import { useAuth } from '../lib/auth.jsx';
import { Badge, Card, Empty, Spinner } from '../lib/ui.jsx';

export default function Settings() {
  const { user } = useAuth();
  const [cfg, setCfg] = useState(null);
  const [prompts, setPrompts] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/manage/config').then(setCfg).catch(e => setError(e.message || '设置加载失败'));
    if (user?.role === 'admin') api('/manage/prompts').then(d => setPrompts(d.list)).catch(e => setError(e.message || 'Prompt 加载失败'));
    else setPrompts([]);
  }, [user?.role]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-6 py-7">
        <div className="font-mono text-[11px] text-ink-faint tracking-[0.2em] mb-1.5">SETTINGS · 偏好设置</div>
        <h1 className="font-display font-black text-[26px] mb-6">工作偏好</h1>

        <Card className="mb-4">
          <div className="text-[13.5px] font-medium flex items-center gap-1.5 mb-1"><Bot size={14} />当前可用模型</div>
          <p className="text-[11.5px] text-ink-faint mb-3">管理员可在「管理后台 → 模型管理」配置 OpenAI / DeepSeek 等真实模型。未配置时使用内置演示模型。</p>
          {error && <div className="text-sm text-cinnabar mb-3" role="alert">{error}</div>}
          {!cfg && !error ? <Spinner /> : cfg ? (
            <div className="space-y-1.5">
              {cfg.chat_models.map(m => (
                <div key={m.id} className="flex items-center gap-2.5 border border-line rounded-md px-3 py-2 bg-white/40 text-[12.5px]">
                  <span className="font-medium">{m.name}</span>
                  <Badge tone={m.configured ? 'green' : 'neutral'}>{m.configured ? '已配置' : '本地演示'}</Badge>
                  <span className="font-mono text-[11px] text-ink-faint ml-auto">{m.provider} · temp {m.temperature} · top_k {m.top_k}{m.is_default ? ' · 默认' : ''}</span>
                </div>
              ))}
              {!cfg.chat_models.length && <Empty title="没有可用模型" />}
            </div>
          ) : null}
        </Card>

        <Card>
          <div className="text-[13.5px] font-medium flex items-center gap-1.5 mb-1"><ScrollText size={14} />系统 Prompt 模板</div>
          <p className="text-[11.5px] text-ink-faint mb-3">所有提示词集中管理、版本化存储，业务代码零硬编码。管理员可编辑。</p>
          {user?.role !== 'admin' ? <div className="text-[12.5px] text-ink-faint">Prompt 模板由管理员统一维护。</div> : !prompts ? <Spinner /> : (
            <div className="space-y-2">
              {prompts.map(p => (
                <details key={p.id} className="border border-line rounded-md bg-white/40 open:bg-white/70">
                  <summary className="px-3.5 py-2.5 text-[13px] font-medium cursor-pointer list-none flex items-center gap-2">
                    <Settings2 size={13} className="text-ink-faint" />{p.name}
                    <span className="font-mono text-[10.5px] text-ink-faint">{p.key}</span>
                    <Badge tone="neutral" className="ml-auto">v{p.version}</Badge>
                  </summary>
                  <pre className="px-3.5 pb-3 text-[12px] leading-relaxed whitespace-pre-wrap text-ink-soft font-body">{p.content}</pre>
                </details>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
