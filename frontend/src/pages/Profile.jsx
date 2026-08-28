import { useEffect, useRef, useState } from 'react';
import { Camera, KeyRound, Mail, ShieldCheck, Trash2 } from 'lucide-react';
import { api, fmtDateFull, logoutLocal } from '../lib/api.jsx';
import { useAuth } from '../lib/auth.jsx';
import { Avatar, Badge, Button, Card, Field, inputCls, useToast } from '../lib/ui.jsx';

export default function Profile() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [prof, setProf] = useState({ name: user.name || '', title: user.title || '', bio: user.bio || '', company: user.company || '' });
  const [avatar, setAvatar] = useState(user.avatar || '');
  const [pw, setPw] = useState({ old: '', next: '' });
  const [code, setCode] = useState('');
  const [mailbox, setMailbox] = useState([]);
  const [keys, setKeys] = useState([]);
  const [newKey, setNewKey] = useState(null);
  const fileRef = useRef(null);

  const loadMail = () => api('/auth/mailbox').then(d => setMailbox(d.mails)).catch(() => {});
  const loadKeys = () => api('/auth/api-keys').then(d => setKeys(d.keys)).catch(() => {});
  useEffect(() => { loadMail(); loadKeys(); }, []);

  const pickAvatar = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const img = new Image();
    const objectUrl = URL.createObjectURL(f);
    img.onload = () => {
      const size = 160, canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      const m = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, size, size);
      setAvatar(canvas.toDataURL('image/jpeg', 0.85));
      URL.revokeObjectURL(objectUrl);
    };
    img.onerror = () => URL.revokeObjectURL(objectUrl);
    img.src = objectUrl;
    e.target.value = '';
  };

  const saveProfile = async () => {
    try { const d = await api('/auth/profile', { method: 'PUT', body: { ...prof, avatar } }); setUser(d.user); toast('资料已保存', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  };
  const changePw = async () => {
      try { await api('/auth/change-password', { method: 'POST', body: { old_password: pw.old, new_password: pw.next } }); toast('密码已修改，请重新登录', 'success'); setPw({ old: '', next: '' }); logoutLocal(); setUser(null); }
    catch (e) { toast(e.message, 'error'); }
  };
  const verify = async () => {
    try { await api('/auth/verify-email', { method: 'POST', body: { code } }); toast('邮箱验证成功 ✓', 'success'); setUser({ ...user, email_verified: 1 }); }
    catch (e) { toast(e.message, 'error'); }
  };
  const createKey = async () => {
    try { const d = await api('/auth/api-keys', { method: 'POST', body: { name: 'default' } }); setNewKey(d.key); loadKeys(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const revokeKey = async (id) => { try { await api(`/auth/api-keys/${id}`, { method: 'DELETE' }); loadKeys(); } catch (e) { toast(e.message, 'error'); } };

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-6 py-7">
        <div className="font-mono text-[11px] text-ink-faint tracking-[0.2em] mb-1.5">PROFILE · 个人中心</div>
        <h1 className="font-display font-black text-[26px] mb-6">个人资料</h1>

        <div className="grid lg:grid-cols-2 gap-4">
          {/* 基本资料 */}
          <Card className="space-y-4">
            <div className="flex items-center gap-4">
              <div role="button" tabIndex={0} aria-label="更换头像" className="relative group cursor-pointer rounded-full" onClick={() => fileRef.current?.click()} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } }}>
                <Avatar name={prof.name || user.email} src={avatar} size={64} />
                <div className="absolute inset-0 rounded-full bg-night/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"><Camera size={16} className="text-white" /></div>
                <input ref={fileRef} type="file" hidden accept="image/*" onChange={pickAvatar} />
              </div>
              <div>
                <div className="text-[14px] font-medium">{user.email}</div>
                <div className="flex gap-1.5 mt-1">
                  <Badge tone={user.role === 'admin' ? 'ink' : 'neutral'}>{user.role === 'admin' ? '管理员' : '普通用户'}</Badge>
                  <Badge tone={user.email_verified ? 'green' : 'red'}>{user.email_verified ? '邮箱已验证' : '邮箱未验证'}</Badge>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="称呼"><input className={inputCls} value={prof.name} onChange={e => setProf(p => ({ ...p, name: e.target.value }))} /></Field>
              <Field label="头衔"><input className={inputCls} placeholder="如：历史研究员" value={prof.title} onChange={e => setProf(p => ({ ...p, title: e.target.value }))} /></Field>
            </div>
            <Field label="机构"><input className={inputCls} value={prof.company} onChange={e => setProf(p => ({ ...p, company: e.target.value }))} /></Field>
            <Field label="简介"><textarea className={`${inputCls} resize-none`} rows={2} value={prof.bio} onChange={e => setProf(p => ({ ...p, bio: e.target.value }))} /></Field>
            <div className="flex justify-end"><Button onClick={saveProfile}>保存资料</Button></div>
          </Card>

          <div className="space-y-4">
            {/* 邮箱验证 */}
            {!user.email_verified && (
              <Card className="border-gold/40">
                <div className="text-[13.5px] font-medium flex items-center gap-1.5 mb-2"><Mail size={14} className="text-gold" />邮箱验证</div>
                <div className="flex gap-2">
                  <input className={`${inputCls} font-mono`} placeholder="6 位验证码" value={code} onChange={e => setCode(e.target.value)} />
                  <Button variant="outline" onClick={verify}>验证</Button>
                  <Button variant="ghost" onClick={async () => { try { await api('/auth/resend-verify', { method: 'POST' }); toast('验证码已重发', 'success'); loadMail(); } catch (e) { toast(e.message, 'error'); } }}>重发</Button>
                </div>
              </Card>
            )}
            {/* 修改密码 */}
            <Card className="space-y-3">
              <div className="text-[13.5px] font-medium flex items-center gap-1.5"><KeyRound size={14} />修改密码</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input className={inputCls} type="password" placeholder="当前密码" value={pw.old} onChange={e => setPw(p => ({ ...p, old: e.target.value }))} />
                <input className={inputCls} type="password" placeholder="新密码（≥8 位）" value={pw.next} onChange={e => setPw(p => ({ ...p, next: e.target.value }))} />
              </div>
              <div className="flex justify-end"><Button variant="outline" size="sm" onClick={changePw} disabled={!pw.old || pw.next.length < 8}>更新密码</Button></div>
            </Card>
            {/* API Keys */}
            <Card>
              <div className="text-[13.5px] font-medium flex items-center gap-1.5 mb-1"><ShieldCheck size={14} />API Keys</div>
              <p className="text-[11.5px] text-ink-faint mb-3">用于程序化访问書閣接口（密钥仅创建时展示一次）。</p>
              {newKey && <div className="mb-3 rounded-md bg-jade/10 border border-jade/30 px-3 py-2 font-mono text-[12px] break-all">{newKey}</div>}
              <div className="space-y-1.5">
                {keys.map(k => (
                  <div key={k.id} className="flex items-center gap-2 text-[12.5px] border border-line rounded-md px-2.5 py-1.5 bg-white/40">
                    <span className="font-medium">{k.name}</span>
                    <span className="font-mono text-[11px] text-ink-faint ml-2">{k.key_prefix}…</span>
                    <span className="text-[10.5px] text-ink-faint ml-auto">{k.revoked_at ? '已吊销' : fmtDateFull(k.created_at)}</span>
                    {!k.revoked_at && <button aria-label={`吊销 ${k.name} 密钥`} title="吊销密钥" className="text-ink-faint hover:text-cinnabar" onClick={() => revokeKey(k.id)}><Trash2 size={12} /></button>}
                  </div>
                ))}
              </div>
              <Button variant="outline" size="sm" className="mt-3" onClick={createKey}>创建新密钥</Button>
            </Card>
          </div>
        </div>

        {/* 模拟收件箱 */}
        <Card className="mt-4" pad={false}>
          <div className="px-5 pt-4 pb-2 flex items-center gap-2">
            <Mail size={14} className="text-ink-faint" />
            <h3 className="font-display font-bold text-[15px]">收件箱</h3>
            <span className="text-[11px] text-ink-faint">演示环境模拟邮件服务（SMTP 未接入），验证码请在此查阅</span>
          </div>
          <div className="px-5 pb-4 space-y-2 max-h-72 overflow-y-auto">
            {mailbox.map(m => (
              <div key={m.id} className="border border-line rounded-lg px-3.5 py-2.5 bg-white/40">
                <div className="flex items-center gap-2 text-[12px]">
                  <Badge tone={m.kind === 'verify' ? 'gold' : 'red'}>{m.kind === 'verify' ? '邮箱验证' : '密码重置'}</Badge>
                  <span className="font-medium">{m.subject}</span>
                  <span className="ml-auto font-mono text-[10.5px] text-ink-faint">{fmtDateFull(m.created_at)}</span>
                </div>
                <div className="text-[12.5px] text-ink-soft mt-1">{m.body}</div>
              </div>
            ))}
            {!mailbox.length && <div className="text-center text-[12.5px] text-ink-faint py-6">暂无邮件</div>}
          </div>
        </Card>
      </div>
    </div>
  );
}
