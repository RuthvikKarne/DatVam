
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { DatasetSummary, Message, AnalysisResponse, DashboardItem, ChartConfig, AIInsight } from './types.ts';
import { GeminiDataService } from './services/geminiService.ts';
import { parseCSV, generateSummary } from './utils/dataProcessor.ts';
import { Visualizer } from './components/Visualizer.tsx';

const PALETTES = {
  indigo: ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308'],
  emerald: ['#10b981', '#059669', '#34d399', '#6ee7b7', '#065f46', '#047857'],
  warm: ['#f43f5e', '#fb7185', '#fda4af', '#fecdd3', '#e11d48', '#be123c'],
  slate: ['#475569', '#1e293b', '#64748b', '#94a3b8', '#334155', '#0f172a'],
  vibrant: ['#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', '#98D8C8', '#F7DC6F'],
};

const STORAGE_KEY = 'datvam_dashboard_state';

interface AppSnapshot {
  dashboardItems: DashboardItem[];
  globalSearch: string;
}

const MarkdownText: React.FC<{ content: string }> = ({ content }) => {
  const parts = content.split('\n');
  return (
    <div className="space-y-4 text-sm font-medium leading-relaxed">
      {parts.map((part, i) => {
        if (part.startsWith('###')) return <h3 key={i} className="text-lg font-black orbitron-heading mt-6 border-b border-slate-100 pb-2">{part.replace('###', '')}</h3>;
        if (part.startsWith('##')) return <h2 key={i} className="text-xl font-black orbitron-heading mt-8">{part.replace('##', '')}</h2>;
        if (part.startsWith('#')) return <h1 key={i} className="text-2xl font-black orbitron-heading mt-10">{part.replace('#', '')}</h1>;
        if (part.startsWith('- ') || part.startsWith('* ')) return <li key={i} className="ml-4 list-disc text-slate-600">{part.substring(2).trim()}</li>;
        if (part.trim() === '') return <div key={i} className="h-2" />;
        return <p key={i} className="text-slate-700">{part}</p>;
      })}
    </div>
  );
};

const HighlightText: React.FC<{ text: string; search: string }> = ({ text, search }) => {
  if (!search.trim()) return <>{text}</>;
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) => 
        regex.test(part) ? <mark key={i} className="bg-indigo-100 text-indigo-700 px-0.5 rounded-sm">{part}</mark> : part
      )}
    </>
  );
};

const ConnectionGate: React.FC<{ onConnected: () => void }> = ({ onConnected }) => {
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const check = async () => {
      // Robust check for various ways API_KEY might be defined or shimmed
      const key = process.env.API_KEY;
      if (key && key !== 'undefined' && key.trim() !== '') {
        onConnected();
        return;
      }
      const aiStudio = (window as any).aistudio;
      if (aiStudio) {
        const hasKey = await aiStudio.hasSelectedApiKey();
        if (hasKey) {
          onConnected();
          return;
        }
      }
      setChecking(false);
    };
    check();
  }, [onConnected]);

  const handleConnect = async () => {
    const aiStudio = (window as any).aistudio;
    if (aiStudio) {
      await aiStudio.openSelectKey();
      onConnected();
    } else {
      alert("Missing Gemini API Key. If you are on Vercel, please add API_KEY to your Environment Variables. If running locally, check your .env file.");
    }
  };

  if (checking) return null;

  return (
    <div className="fixed inset-0 bg-white z-[200] flex items-center justify-center p-6">
      <div className="max-w-xl w-full text-center">
        <div className="w-24 h-24 bg-indigo-600 rounded-[2.5rem] flex items-center justify-center mx-auto mb-10 shadow-2xl animate-pulse">
          <svg className="w-12 h-12 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M12 2L2 22h20L12 2z" />
          </svg>
        </div>
        <h1 className="text-4xl font-black orbitron-heading mb-6 tracking-tighter">Initialize Analyst</h1>
        <p className="text-slate-500 mb-10 text-lg font-medium leading-relaxed">
          Connect your Gemini project to activate Datvam's full suite of automated data science and predictive analysis tools.
        </p>
        <button onClick={handleConnect} className="w-full py-6 bg-slate-900 text-white rounded-[2.5rem] text-xl font-black hover:bg-slate-800 transition-all shadow-xl orbitron-heading mb-6">
          ESTABLISH CONNECTION
        </button>
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
          Requires a Gemini API key. <br/>
          <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" className="text-indigo-600 underline" rel="noopener noreferrer">Billing Documentation</a>
        </p>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [data, setData] = useState<any[] | null>(null);
  const [summary, setSummary] = useState<DatasetSummary | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isTipsModalOpen, setIsTipsModalOpen] = useState(false);
  const [input, setInput] = useState('');
  const [activeTab, setActiveTab] = useState<'chat' | 'data' | 'insights' | 'dashboard'>('chat');
  const [explorerView, setExplorerView] = useState<'records' | 'stats'>('records');
  const [dashboardItems, setDashboardItems] = useState<DashboardItem[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  });
  const [globalSearch, setGlobalSearch] = useState('');
  const [past, setPast] = useState<AppSnapshot[]>([]);
  const [future, setFuture] = useState<AppSnapshot[]>([]);
  const [customColors, setCustomColors] = useState<string[]>(PALETTES.indigo);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const geminiService = useRef(new GeminiDataService());
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dashboardItems));
  }, [dashboardItems]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isAnalyzing]);

  const recordState = useCallback(() => {
    setPast(prev => [...prev, { dashboardItems, globalSearch }].slice(-50));
    setFuture([]);
  }, [dashboardItems, globalSearch]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        let parsedData: any[];
        if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls')) {
          const buffer = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(buffer, { type: 'array' });
          parsedData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
        } else {
          parsedData = parseCSV(event.target?.result as string);
        }
        const dataSummary = generateSummary(parsedData);
        setData(parsedData);
        setSummary(dataSummary);
        setIsAnalyzing(true);
        setActiveTab('chat');
        
        // Initial deep dive
        const initial = await geminiService.current.getInitialInsights(dataSummary);
        setMessages([{ id: Date.now().toString(), role: 'assistant', content: initial.answer, timestamp: Date.now(), data: initial }]);
      } catch (err: any) {
        console.error("Upload Error:", err);
        const errorMsg = err.message?.includes('API_KEY') 
          ? "Connection failed. Please verify your Gemini API Key is active and correctly set in your environment variables."
          : `Analyst Failure: ${err.message || 'The data structure could not be mapped.'}`;
        
        setMessages([{ 
          id: Date.now().toString(), 
          role: 'assistant', 
          content: `### ⚠️ ANALYSIS HALTED\n\n${errorMsg}`, 
          timestamp: Date.now() 
        }]);
      } finally {
        setIsAnalyzing(false);
      }
    };
    if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls')) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  };

  const handleSendMessage = async (query?: string) => {
    const text = query || input;
    if (!text.trim() || !summary) return;
    setMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', content: text, timestamp: Date.now() }]);
    setInput('');
    setIsAnalyzing(true);
    try {
      const history = messages.map(m => ({ role: m.role, parts: [{ text: m.content }] }));
      const response = await geminiService.current.analyzeDataset(summary, text, history);
      setMessages(prev => [...prev, { id: Date.now().toString(), role: 'assistant', content: response.answer, timestamp: Date.now(), data: response }]);
    } catch (err: any) {
      console.error("Chat Error:", err);
      setMessages(prev => [...prev, { 
        id: Date.now().toString(), 
        role: 'assistant', 
        content: `### ⚠️ PROCESSING ERROR\n\nI encountered a hurdle: ${err.message || 'Request failed'}. This usually happens due to API limits or network instability.`, 
        timestamp: Date.now() 
      }]);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const addToDashboard = (item: ChartConfig | AIInsight, type: 'chart' | 'insight') => {
    const title = type === 'chart' ? (item as ChartConfig).title : (item as AIInsight).title;
    if (dashboardItems.find(i => i.title === title)) return;
    recordState();
    setDashboardItems(prev => [...prev, { id: Date.now().toString(), title, type, data: item }]);
  };

  const processedData = useMemo(() => {
    if (!data) return [];
    if (!globalSearch.trim()) return data;
    return data.filter(row => Object.values(row).some(v => String(v).toLowerCase().includes(globalSearch.toLowerCase())));
  }, [data, globalSearch]);

  if (!isConnected) return <ConnectionGate onConnected={() => setIsConnected(true)} />;

  return (
    <div className="flex h-screen bg-white text-slate-900 overflow-hidden">
      <aside className="w-20 lg:w-72 bg-slate-50 border-r border-slate-100 flex flex-col py-10 shrink-0">
        <div className="px-8 mb-16 flex items-center gap-4">
          <div className="w-11 h-11 bg-slate-900 rounded-2xl flex items-center justify-center shadow-lg"><svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M12 2L2 22h20L12 2z" /></svg></div>
          <div className="hidden lg:block font-black orbitron-heading tracking-tighter text-lg">DATVAM</div>
        </div>
        <nav className="flex-1 px-4 space-y-2">
          <SidebarLink active={activeTab === 'chat'} onClick={() => setActiveTab('chat')} icon={<ChatIcon />} label="Analysis Hub" />
          <SidebarLink active={activeTab === 'insights'} onClick={() => setActiveTab('insights')} icon={<InsightIcon />} label="Insights" />
          <SidebarLink active={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} icon={<DashboardIcon />} label="Board" />
          <SidebarLink active={activeTab === 'data'} onClick={() => setActiveTab('data')} icon={<TableIcon />} label="Explorer" />
        </nav>
        <button onClick={() => setIsTipsModalOpen(true)} className="mx-4 mt-auto flex items-center gap-5 px-6 py-4 rounded-2xl text-slate-400 hover:text-slate-900 hover:bg-white transition-all"><TipsIcon /><span className="hidden lg:inline text-[10px] font-black uppercase tracking-widest">Guide</span></button>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 bg-white relative">
        <header className="h-24 border-b border-slate-100 flex items-center justify-between px-10 shrink-0 glass-blur z-40 sticky top-0">
          <h2 className="text-2xl font-black orbitron-heading uppercase tracking-tighter">{activeTab}</h2>
          <div className="flex items-center gap-6">
            <button onClick={() => fileInputRef.current?.click()} className="px-8 py-3 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl hover:bg-slate-800 transition-all">{data ? 'REFRESH DATA' : 'LOAD DATASET'}</button>
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept=".csv,.xlsx,.xls" />
          </div>
        </header>

        <div className="flex-1 overflow-hidden flex flex-col bg-white">
          {!data ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-12 max-w-2xl mx-auto">
              <div className="w-32 h-32 bg-slate-900 rounded-[3.5rem] flex items-center justify-center mb-12 shadow-2xl animate-bounce"><svg className="w-16 h-16 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 2L2 22h20L12 2z" /></svg></div>
              <h2 className="text-5xl font-black orbitron-heading leading-[0.9] mb-8">AI DATA ANALYST</h2>
              <p className="text-lg text-slate-500 font-medium mb-12 leading-relaxed">Drop your spreadsheets to activate automated statistical auditing, predictive insights, and professional visualization.</p>
              <button onClick={() => fileInputRef.current?.click()} className="px-16 py-6 bg-indigo-600 text-white rounded-[2.5rem] orbitron-heading font-black text-xl shadow-2xl hover:bg-indigo-700 transition-all">UPLOAD FILE</button>
            </div>
          ) : (
            <>
              {activeTab === 'chat' && (
                <div className="flex-1 flex flex-col overflow-hidden relative">
                  <div className="flex-1 overflow-y-auto p-10 space-y-12 pb-40 custom-scrollbar">
                    {messages.map((m) => (
                      <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} gap-6`}>
                        <div className={`max-w-[85%] px-10 py-8 rounded-[3rem] shadow-sm border ${m.role === 'user' ? 'bg-slate-900 text-white rounded-tr-none border-slate-900' : 'bg-slate-50 text-slate-800 rounded-tl-none border-slate-100'}`}>
                          {m.role === 'assistant' ? <MarkdownText content={m.content} /> : <p className="text-sm font-bold">{m.content}</p>}
                        </div>
                        {m.data?.visualizations?.map((viz, i) => (
                          <div key={i} className="w-full relative group">
                            <button onClick={() => addToDashboard(viz, 'chart')} className="absolute top-6 right-6 z-10 w-12 h-12 bg-white border border-slate-100 rounded-2xl opacity-0 group-hover:opacity-100 shadow-2xl transition-all hover:scale-110 flex items-center justify-center"><PlusIcon /></button>
                            <Visualizer config={viz} data={data} colors={customColors} />
                          </div>
                        ))}
                      </div>
                    ))}
                    {isAnalyzing && (
                      <div className="bg-indigo-50 px-10 py-6 rounded-[2.5rem] rounded-tl-none border border-indigo-100 flex items-center gap-6 animate-pulse">
                        <div className="flex gap-2">
                          {[0, 0.2, 0.4].map(d => <div key={d} className="w-2.5 h-2.5 bg-indigo-600 rounded-full animate-bounce" style={{ animationDelay: `${d}s` }}></div>)}
                        </div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-indigo-600">Datvam is performing deep statistical reasoning...</span>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                  <div className="absolute bottom-0 left-0 right-0 p-10 bg-gradient-to-t from-white via-white to-transparent">
                    <div className="max-w-5xl mx-auto flex gap-6">
                      <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} placeholder="Ask about trends, correlations, or anomalies..." className="flex-1 px-10 py-6 bg-white border border-slate-200 rounded-[2.5rem] shadow-2xl focus:border-indigo-500 outline-none text-sm font-bold" />
                      <button onClick={() => handleSendMessage()} disabled={!input.trim() || isAnalyzing} className="w-20 h-20 bg-slate-900 text-white rounded-[2.5rem] flex items-center justify-center shadow-2xl hover:bg-slate-800 transition-all disabled:opacity-20"><SendIcon /></button>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'data' && (
                <div className="flex-1 flex flex-col overflow-hidden bg-white">
                   <div className="px-10 py-8 border-b border-slate-50 flex items-center justify-between">
                     <div className="flex gap-6">
                       <button onClick={() => setExplorerView('records')} className={`text-[10px] font-black uppercase tracking-[0.2em] ${explorerView === 'records' ? 'text-indigo-600 border-b-2 border-indigo-600 pb-2' : 'text-slate-400'}`}>Records</button>
                       <button onClick={() => setExplorerView('stats')} className={`text-[10px] font-black uppercase tracking-[0.2em] ${explorerView === 'stats' ? 'text-indigo-600 border-b-2 border-indigo-600 pb-2' : 'text-slate-400'}`}>Stats Hub</button>
                     </div>
                     <input value={globalSearch} onChange={(e) => setGlobalSearch(e.target.value)} placeholder="Live filter records..." className="bg-slate-50 px-6 py-3 rounded-xl border-none text-[10px] font-bold outline-none min-w-[300px]" />
                   </div>
                   <div className="flex-1 overflow-auto p-10 custom-scrollbar">
                     {explorerView === 'records' ? (
                       <table className="w-full text-left border-separate border-spacing-0 rounded-[2rem] border border-slate-100 overflow-hidden shadow-sm">
                         <thead className="bg-slate-50">
                           <tr>{summary?.columns.map(c => <th key={c.name} className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100">{c.name}</th>)}</tr>
                         </thead>
                         <tbody className="divide-y divide-slate-50">
                           {processedData.slice(0, 100).map((row, i) => <tr key={i} className="hover:bg-indigo-50/30 transition-colors">{summary?.columns.map(c => <td key={c.name} className="px-6 py-4 text-xs font-bold text-slate-700 whitespace-nowrap"><HighlightText text={String(row[c.name])} search={globalSearch} /></td>)}</tr>)}
                         </tbody>
                       </table>
                     ) : (
                       <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
                         {summary?.columns.map(col => (
                           <div key={col.name} className="bg-slate-50 rounded-[2.5rem] p-10 border border-slate-100 flex flex-col">
                             <h4 className="text-[10px] font-black uppercase tracking-widest text-indigo-600 mb-8">{col.name}</h4>
                             <div className="space-y-4 text-xs font-bold text-slate-600">
                               <div className="flex justify-between"><span>TYPE</span><span className="text-slate-900">{col.type}</span></div>
                               <div className="flex justify-between"><span>UNIQUES</span><span className="text-slate-900">{col.uniqueCount}</span></div>
                               <div className="flex justify-between"><span>NULLS</span><span className="text-slate-900">{col.nullCount}</span></div>
                               {col.type === 'number' && (
                                 <div className="pt-4 border-t border-slate-200 mt-4 space-y-4">
                                   <div className="flex justify-between"><span>MEAN</span><span className="text-indigo-600">{col.mean?.toFixed(2)}</span></div>
                                   <div className="flex justify-between"><span>MAX</span><span className="text-slate-900">{col.max}</span></div>
                                 </div>
                               )}
                             </div>
                           </div>
                         ))}
                       </div>
                     )}
                   </div>
                </div>
              )}

              {activeTab === 'insights' && (
                <div className="flex-1 overflow-y-auto p-10 grid grid-cols-1 lg:grid-cols-2 gap-10 custom-scrollbar max-w-7xl mx-auto">
                  {messages.flatMap(m => m.data?.insights || []).map((insight, idx) => (
                    <InsightCard key={idx} insight={insight} data={data} palette={customColors} onAdd={() => addToDashboard(insight, 'insight')} />
                  ))}
                </div>
              )}

              {activeTab === 'dashboard' && (
                <div className="flex-1 overflow-y-auto p-10 grid grid-cols-1 lg:grid-cols-2 gap-10 custom-scrollbar max-w-7xl mx-auto">
                  {dashboardItems.map(item => (
                    <div key={item.id} className="relative group">
                      <button onClick={() => setDashboardItems(prev => prev.filter(i => i.id !== item.id))} className="absolute -top-3 -right-3 z-30 w-10 h-10 bg-white border border-slate-200 text-rose-500 rounded-2xl flex items-center justify-center opacity-0 group-hover:opacity-100 shadow-2xl transition-all"><CloseIcon /></button>
                      {item.type === 'chart' ? <Visualizer config={item.data as ChartConfig} data={data} colors={customColors} /> : <InsightCard insight={item.data as AIInsight} data={data} palette={customColors} isDashboard />}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};

const SidebarLink: React.FC<{ active: boolean; onClick: () => void; icon: React.ReactNode; label: string }> = ({ active, onClick, icon, label }) => (
  <button onClick={onClick} className={`w-full flex items-center gap-5 px-6 py-5 rounded-2xl transition-all group ${active ? 'bg-indigo-600 text-white shadow-xl' : 'text-slate-400 hover:text-slate-900 hover:bg-slate-100'}`}>
    <div className={`transition-transform duration-300 ${active ? 'scale-110' : 'group-hover:translate-x-1'}`}>{icon}</div>
    <span className={`hidden lg:inline text-[10px] font-black uppercase tracking-widest ${active ? 'opacity-100' : 'opacity-60'}`}>{label}</span>
  </button>
);

const InsightCard: React.FC<{ insight: AIInsight; data: any[]; palette: string[]; onAdd?: () => void; isDashboard?: boolean }> = ({ insight, data, palette, onAdd, isDashboard }) => (
  <div className="bg-white border border-slate-100 rounded-[3rem] p-10 shadow-sm transition-all hover:shadow-xl group">
    <div className="flex justify-between items-start mb-8">
      <div className="flex items-center gap-4">
        <div className={`w-3 h-3 rounded-full ${insight.priority === 'high' ? 'bg-rose-500 animate-pulse' : 'bg-emerald-400'}`}></div>
        <h3 className="text-xl font-black orbitron-heading tracking-tighter uppercase">{insight.title}</h3>
      </div>
      {!isDashboard && onAdd && <button onClick={onAdd} className="w-12 h-12 bg-slate-50 text-slate-300 rounded-2xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all hover:text-indigo-600"><PlusIcon /></button>}
    </div>
    <p className="text-sm font-medium text-slate-600 leading-relaxed mb-10">{insight.description}</p>
    {insight.chartSuggestion && <Visualizer config={insight.chartSuggestion} data={data} colors={palette} />}
  </div>
);

const ChatIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" /></svg>;
const InsightIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>;
const DashboardIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>;
const TableIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" /></svg>;
const SendIcon = () => <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>;
const PlusIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M12 6v6m0 0v6m0-6h6m-6 0H6" /></svg>;
const CloseIcon = () => <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" /></svg>;
const TipsIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" /></svg>;

export default App;
