import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.jsx';
import { useToast, Button, Field, inputCls } from '../lib/ui.jsx';
import { useAuth } from '../lib/auth.jsx';

export default function AuthPage({ mode }) {
  const { login, register } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const loc = useLocation();
  const [form, setForm] = useState({ email: '', password: '', name: '', code: '' });
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(mode === 'forgot' ? 'forgot' : mode); // login | register | forgot | reset
  useEffect(() => {
    setStep(mode === 'forgot' ? 'forgot' : mode);
  }, [mode]);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (step === 'login') {
        await login(form.email, form.password);
        toast('欢迎回来', 'success');
        nav(loc.state?.from || '/dashboard');
      } else if (step === 'register') {
        await register(form.email, form.password, form.name);
        toast('注册成功，验证码已发送至邮箱（可在个人中心 → 收件箱查看）', 'success');
        nav('/dashboard');
      } else if (step === 'forgot') {
        await api('/auth/forgot-password', { method: 'POST', body: { email: form.email } });
        toast('验证码已发送，请查看收件箱（演示环境：个人中心 → 收件箱）', 'success');
        setStep('reset');
      } else if (step === 'reset') {
        await api('/auth/reset-password', { method: 'POST', body: { email: form.email, code: form.code, new_password: form.password } });
        toast('密码已重置，请登录', 'success');
        setStep('login');
      }
    } catch (err) { toast(err.message, 'error'); }
    setBusy(false);
  };

  const quick = async (email, password) => {
    setBusy(true);
    try { await login(email, password); nav('/dashboard'); } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };

  return (
    <div className="h-full flex">
      {/* 品牌区 */}
      <div className="hidden lg:flex w-[42%] night-bg text-paper flex-col justify-between p-10 relative overflow-hidden">
        <div className="absolute -right-24 -top-24 w-80 h-80 rounded-full bg-cinnabar/12 blur-3xl" />
        <div className="flex items-center gap-3">
          <div className="seal text-base font-black px-1.5 py-2">書閣</div>
          <div className="font-mono text-[10px] tracking-[0.25em] text-[#8d8168]">SHUGE KNOWLEDGE ENGINE · v2.0</div>
        </div>
        <div>
          <h1 className="font-display font-black text-[44px] leading-[1.25]">
            万卷藏书，<br />一问即答。
          </h1>
          <p className="text-[#b8ac97] text-sm leading-7 mt-5 max-w-sm">
            企业级 RAG 知识库引擎 —— 多格式文档流水线、结构化智能分块、混合检索与重排序、流式问答与引用溯源，一站齐备。
          </p>
          <div className="mt-8 space-y-2.5 text-[13px] text-[#cfc3ab]">
            {['PDF / Office / Markdown / 网页 / RSS 全格式入库', 'Vector × BM25 混合检索 + Rerank', '流式生成 · 引用来源 · 注入防护', '成员协作 · 任务队列 · 成本审计'].map(t => (
              <div key={t} className="flex items-center gap-2.5"><span className="w-1.5 h-1.5 rounded-full bg-cinnabar inline-block shrink-0" />{t}</div>
            ))}
          </div>
        </div>
        <div className="text-[11px] text-[#6f6550] font-mono">© 2026 SHUGE · 演示环境 · admin@shuge.dev / admin12345</div>
      </div>

      {/* 表单区 */}
      <div className="flex-1 flex items-center justify-center p-6 paper-bg">
        <div className="w-full max-w-[380px] fade-up">
          <div className="lg:hidden flex items-center gap-2 mb-8">
            <div className="seal text-sm font-black px-1 py-1.5">書閣</div>
            <span className="font-display font-black text-lg">書閣</span>
          </div>
          <h2 className="font-display font-black text-2xl">
            {step === 'login' ? '登入書閣' : step === 'register' ? '开一个新书架' : step === 'forgot' ? '忘记密码' : '重置密码'}
          </h2>
          <p className="text-[13px] text-ink-faint mt-1.5 mb-7">
            {step === 'login' ? '输入邮箱与密码继续你的研究工作' : step === 'register' ? '注册后将收到一封邮箱验证邮件' : step === 'forgot' ? '输入注册邮箱，我们将发送验证码' : '输入验证码与新密码'}
          </p>
          <form onSubmit={submit} className="space-y-4">
            {step === 'register' && (
              <Field label="称呼"><input className={inputCls} placeholder="你的名字" value={form.name} onChange={set('name')} /></Field>
            )}
            <Field label="邮箱">
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                <input className={`${inputCls} pl-9`} type="email" required placeholder="you@example.com" value={form.email} onChange={set('email')} />
              </div>
            </Field>
            {(step === 'reset') && (
              <Field label="验证码">
                <div className="relative">
                  <ShieldCheck size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <input className={`${inputCls} pl-9 font-mono`} placeholder="6 位数字验证码" value={form.code} onChange={set('code')} />
                </div>
              </Field>
            )}
            {step !== 'forgot' && (
              <Field label={step === 'reset' ? '新密码' : '密码'} hint="至少 8 位">
                <div className="relative">
                  <KeyRound size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <input className={`${inputCls} pl-9`} type="password" required minLength={8} placeholder="••••••••" value={form.password} onChange={set('password')} />
                </div>
              </Field>
            )}
            <Button type="submit" className="w-full !py-2.5" loading={busy} size="lg">
              {step === 'login' ? '进入書閣' : step === 'register' ? '创建账号' : step === 'forgot' ? '发送验证码' : '重置密码'} <ArrowRight size={15} />
            </Button>
          </form>

          <div className="flex items-center justify-between mt-5 text-[13px]">
            {step === 'login' ? (
              <>
                <Link to="/register" className="text-cinnabar hover:underline underline-offset-4">注册新账号</Link>
                <button onClick={() => setStep('forgot')} className="text-ink-soft hover:text-ink">忘记密码？</button>
              </>
            ) : (
              <button type="button" onClick={() => nav('/login')} className="text-cinnabar hover:underline underline-offset-4">← 返回登录</button>
            )}
          </div>

          {step === 'login' && (
            <div className="mt-8 rounded-lg border border-dashed border-line bg-paper-card/60 p-3.5">
              <div className="text-[11px] text-ink-faint mb-2 font-mono tracking-wide">DEMO ACCOUNTS · 一键体验</div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => quick('demo@shuge.dev', 'demo12345')} disabled={busy}>普通用户</Button>
                <Button variant="ink" size="sm" className="flex-1" onClick={() => quick('admin@shuge.dev', 'admin12345')} disabled={busy}>管理员</Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
