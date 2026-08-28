import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { BookOpenText, Database, FileText, LayoutDashboard, LogOut, Menu, MessagesSquare, ScrollText, Settings, Shield, User as UserIcon, Wrench } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { Avatar } from '../lib/ui.jsx';
import { useState } from 'react';

function NavItem({ to, icon: Icon, children, onClick }) {
  return (
    <NavLink to={to} onClick={onClick} end={to === '/dashboard'}
      className={({ isActive }) => `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] transition-all ${
        isActive ? 'bg-cinnabar text-[#f9f4e8] shadow-sm font-medium' : 'text-[#b8ac97] hover:text-paper hover:bg-white/5'}`}>
      <Icon size={15.5} strokeWidth={1.8} />{children}
    </NavLink>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex h-full">
      {sidebarOpen && <button aria-label="关闭导航" className="fixed inset-0 z-30 bg-night/45 md:hidden" onClick={() => setSidebarOpen(false)} />}
      <aside className={`${sidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'} fixed md:relative z-40 md:z-auto inset-y-0 left-0 w-[212px] shrink-0 night-bg text-paper flex flex-col border-r border-black/20 transition-transform duration-200`}>
        <div className="flex items-center gap-2.5 px-4 pt-5 pb-4">
          <div className="seal text-[13px] font-black px-1 py-1.5 leading-none">書閣</div>
          <div>
            <div className="font-display font-black text-[17px] tracking-wide leading-5">書閣</div>
            <div className="text-[9.5px] text-[#8d8168] font-mono tracking-[0.18em]">SHUGE · RAG ENGINE</div>
          </div>
        </div>
        <nav className="flex-1 px-3 py-2 space-y-0.5 overflow-y-auto" onClick={() => { setMenuOpen(false); setSidebarOpen(false); }}>
          <div className="text-[10px] text-[#7d7259] font-mono px-3 pt-1 pb-1.5 tracking-widest">WORKSPACE</div>
          <NavItem to="/dashboard" icon={LayoutDashboard}>仪表盘</NavItem>
          <NavItem to="/knowledge" icon={BookOpenText}>知识库</NavItem>
          <NavItem to="/chat" icon={MessagesSquare}>AI 对话</NavItem>
          <NavItem to="/documents" icon={FileText}>文档中心</NavItem>
          {user?.role === 'admin' && (
            <>
              <div className="text-[10px] text-[#7d7259] font-mono px-3 pt-3 pb-1.5 tracking-widest">ADMIN</div>
              <NavItem to="/admin" icon={Shield}>管理后台</NavItem>
              <NavItem to="/admin/tasks" icon={Wrench}>任务队列</NavItem>
              <NavItem to="/admin/ai-usage" icon={Database}>AI 用量</NavItem>
              <NavItem to="/admin/logs" icon={ScrollText}>审计日志</NavItem>
            </>
          )}
        </nav>
        <div className="relative border-t border-white/8 p-3">
          {menuOpen && (
            <div role="menu" className="absolute bottom-[64px] left-3 right-3 bg-paper-card text-ink rounded-lg border border-line shadow-xl overflow-hidden fade-up z-20">
              <button role="menuitem" className="w-full text-left px-3.5 py-2.5 text-[13px] hover:bg-paper-deep flex items-center gap-2" onClick={() => { nav('/profile'); setMenuOpen(false); }}><UserIcon size={14} />个人资料</button>
              <button role="menuitem" className="w-full text-left px-3.5 py-2.5 text-[13px] hover:bg-paper-deep flex items-center gap-2" onClick={() => { nav('/settings'); setMenuOpen(false); }}><Settings size={14} />偏好设置</button>
              <button role="menuitem" className="w-full text-left px-3.5 py-2.5 text-[13px] hover:bg-paper-deep flex items-center gap-2 text-cinnabar" onClick={logout}><LogOut size={14} />退出登录</button>
            </div>
          )}
          <button aria-expanded={menuOpen} aria-haspopup="menu" className="w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-white/5 transition-colors" onClick={() => setMenuOpen(o => !o)}>
            <Avatar name={user?.name || user?.email} src={user?.avatar} size={30} />
            <div className="text-left min-w-0 flex-1">
              <div className="text-[13px] font-medium truncate">{user?.name || '用户'}</div>
              <div className="text-[10.5px] text-[#8d8168] truncate">{user?.role === 'admin' ? '管理员' : user?.email}</div>
            </div>
          </button>
        </div>
      </aside>
      <main className="relative flex-1 min-w-0 h-full overflow-hidden paper-bg">
        <button aria-label="打开导航" title="打开导航" className="absolute top-3 left-3 z-20 md:hidden w-9 h-9 inline-flex items-center justify-center rounded-md border border-line bg-paper-card/90 text-ink shadow-sm" onClick={() => setSidebarOpen(true)}><Menu size={17} /></button>
        <Outlet />
      </main>
    </div>
  );
}
