import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import './index.css';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { ToastProvider, Spinner } from './lib/ui.jsx';
import Layout from './components/Layout.jsx';
import AuthPage from './pages/Auth.jsx';
import { lazy, Suspense } from 'react';
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Knowledge = lazy(() => import('./pages/Knowledge.jsx'));
const KnowledgeDetail = lazy(() => import('./pages/KnowledgeDetail.jsx'));
const ChatPage = lazy(() => import('./pages/Chat.jsx'));
const Documents = lazy(() => import('./pages/Documents.jsx'));
const DocumentDetail = lazy(() => import('./pages/DocumentDetail.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));

function Guard({ children, admin = false }) {
  const { user, booting } = useAuth();
  const loc = useLocation();
  if (booting) return <div className="h-full flex items-center justify-center paper-bg"><Spinner text="正在唤醒書閣…" /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return children;
}

function PageFallback() { return <div className="h-full flex items-center justify-center"><Spinner text="加载中…" /></div>; }
function App() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/login" element={<AuthPage key="login" mode="login" />} />
        <Route path="/register" element={<AuthPage key="register" mode="register" />} />
        <Route element={<Guard><Layout /></Guard>}>
          <Route path="/dashboard" element={<Suspense fallback={<PageFallback />}><Dashboard /></Suspense>} />
          <Route path="/knowledge" element={<Suspense fallback={<PageFallback />}><Knowledge /></Suspense>} />
          <Route path="/knowledge/:id" element={<Suspense fallback={<PageFallback />}><KnowledgeDetail /></Suspense>}>
            <Route index element={<Navigate to="documents" replace />} />
            <Route path="documents" element={null} />
            <Route path="search" element={null} />
            <Route path="chat" element={null} />
            <Route path="settings" element={null} />
            <Route path="members" element={null} />
          </Route>
          <Route path="/chat" element={<Suspense fallback={<PageFallback />}><ChatPage /></Suspense>} />
          <Route path="/chat/:id" element={<Suspense fallback={<PageFallback />}><ChatPage /></Suspense>} />
          <Route path="/documents" element={<Suspense fallback={<PageFallback />}><Documents /></Suspense>} />
          <Route path="/documents/:id" element={<Suspense fallback={<PageFallback />}><DocumentDetail /></Suspense>} />
          <Route path="/profile" element={<Suspense fallback={<PageFallback />}><Profile /></Suspense>} />
          <Route path="/settings" element={<Suspense fallback={<PageFallback />}><Settings /></Suspense>} />
          <Route path="/admin" element={<Guard admin><Suspense fallback={<PageFallback />}><Admin /></Suspense></Guard>}>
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
    </Suspense>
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
