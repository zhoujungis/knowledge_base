import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import './index.css';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { ToastProvider, Spinner } from './lib/ui.jsx';
import Layout from './components/Layout.jsx';
import AuthPage from './pages/Auth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Knowledge from './pages/Knowledge.jsx';
import KnowledgeDetail from './pages/KnowledgeDetail.jsx';
import ChatPage from './pages/Chat.jsx';
import Documents from './pages/Documents.jsx';
import DocumentDetail from './pages/DocumentDetail.jsx';
import Profile from './pages/Profile.jsx';
import Settings from './pages/Settings.jsx';
import Admin from './pages/Admin.jsx';

function Guard({ children, admin = false }) {
  const { user, booting } = useAuth();
  const loc = useLocation();
  if (booting) return <div className="h-full flex items-center justify-center paper-bg"><Spinner text="正在唤醒書閣…" /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return children;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage key="login" mode="login" />} />
      <Route path="/register" element={<AuthPage key="register" mode="register" />} />
      <Route element={<Guard><Layout /></Guard>}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/knowledge" element={<Knowledge />} />
        <Route path="/knowledge/:id" element={<KnowledgeDetail />}>
          <Route index element={<Navigate to="documents" replace />} />
          <Route path="documents" element={null} />
          <Route path="search" element={null} />
          <Route path="chat" element={null} />
          <Route path="settings" element={null} />
          <Route path="members" element={null} />
        </Route>
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/chat/:id" element={<ChatPage />} />
        <Route path="/documents" element={<Documents />} />
        <Route path="/documents/:id" element={<DocumentDetail />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/admin" element={<Guard admin><Admin /></Guard>}>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={null} />
          <Route path="users" element={null} />
          <Route path="knowledge" element={null} />
          <Route path="documents" element={null} />
          <Route path="tasks" element={null} />
          <Route path="ai-usage" element={null} />
          <Route path="logs" element={null} />
          <Route path="models" element={null} />
          <Route path="prompts" element={null} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
