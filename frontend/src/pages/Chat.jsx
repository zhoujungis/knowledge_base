import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Layers } from 'lucide-react';
import { api } from '../lib/api.jsx';
import ChatPanel from '../components/ChatPanel.jsx';

export default function ChatPage() {
  const { id } = useParams();
  const [kbs, setKbs] = useState([]);
  const [kbSel, setKbSel] = useState('all'); // all | kb_id

  useEffect(() => { api('/kb').then(d => setKbs(d.list)).catch(() => {}); }, []);
  const kb = kbs.find(k => k.id === kbSel) || null;

  return (
    <div className="h-full flex flex-col p-4 gap-3">
      <div className="flex items-center gap-3">
        <h1 className="font-display font-black text-xl flex items-center gap-2">AI 对话</h1>
        <div className="flex items-center gap-1.5 text-[12.5px] text-ink-soft ml-2">
          <Layers size={13} className="text-ink-faint" />检索范围：
          <select className="text-[12.5px] border border-line rounded-md bg-white/70 px-2 py-1" value={kbSel} onChange={e => setKbSel(e.target.value)}>
            <option value="all">全部知识库</option>
            {kbs.map(k => <option key={k.id} value={k.id}>{k.icon} {k.name}</option>)}
          </select>
        </div>
      </div>
      <div className="flex-1 min-h-0">
        <ChatPanel key={kbSel} kb={kb} initialConvId={id || null} className="h-full" />
      </div>
    </div>
  );
}
