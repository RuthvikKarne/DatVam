
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { DatasetSummary, Message, AnalysisResponse, DashboardItem, ChartConfig, AIInsight } from './types';
import { GeminiDataService } from './services/geminiService';
import { parseCSV, generateSummary } from './utils/dataProcessor';
import { Visualizer } from './components/Visualizer';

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

// Fix: Use the named AIStudio interface and readonly modifier to match the existing environment definition
interface AIStudio {
  hasSelectedApiKey: () => Promise<boolean>;
  openSelectKey: () => Promise<void>;
}

declare global {
  interface Window {
    readonly aistudio: AIStudio;
  }
}

const HighlightText: React.FC<{ text: string; search: string }> = ({ text, search }) => {
  if (!search.trim()) return <>{text}</>;
  const tokens = search.match(/[^\s"]+|"([^"]*)"/g) || [];
  const highlightTokens = tokens
    .map(t => {
      let val = t.replace(/^"|"$/g, '');
      if (val.includes(':')) {
        val = val.split(':')[1];
      }
      return val.replace(/^[><=]+/, '');
    })
    .filter(t => t && !['AND', 'OR', 'NOT'].includes(t.toUpperCase()))
    .map(t => t.toLowerCase());

  if (highlightTokens.length === 0) return <>{text}</>;
  const escapedTokens = highlightTokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escapedTokens.join('|')})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, i) => 
        regex.test(part) ? (
          <mark key={i} className="bg-yellow-200 text-slate-900 rounded-sm px-0.5 font-bold">{part}</mark>
        ) : (
          part
        )
      )}
    </>
  );
};

const ConnectionGate: React.FC<{ onConnected: () => void }> = ({ onConnected }) => {
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const check = async () => {
      // If process.env.API_KEY is already present, we are good to go
      if (process.env.API_KEY) {
        onConnected();
        return;
      }
      
      // Otherwise check if a key has been selected in the studio environment
      if (window.aistudio) {
        const hasKey = await window.aistudio.hasSelectedApiKey();
        if (hasKey) {
          onConnected();
        }
      }
      setChecking(false);
    };
    check();
  }, [onConnected]);

  const handleConnect = async () => {
    if (window.aistudio) {
      await window.aistudio.openSelectKey();
      // Assume success as per instructions to avoid race conditions
      onConnected();
    } else {
      alert("API Key missing. Please set API_KEY in your environment variables or run in an AI Studio environment.");
    }
  };

  if (checking) return null;

  return (
    <div className="fixed inset-0 bg-white z-[200] flex items-center justify-center p-6 overflow-auto">
      <div className="max-w-xl w-full text-center">
        <div className="w-24 h-24 bg-slate-900 rounded-[2.5rem] flex items-center justify-center mx-auto mb-10 shadow-2xl">
          <svg className="w-12 h-12 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M12 2L2 22h20L12 2z" />
          </svg>
        </div>
        <h1 className="text-4xl font-black orbitron-heading mb-6 tracking-tighter">Connection Required</h1>
        <p className="text-slate-500 mb-10 text-lg font-medium leading-relaxed">
          Datvam requires a Gemini API connection to perform advanced statistical analysis and generate visualizations. 
          Connect your account to start analyzing your data.
        </p>
        <div className="bg-slate-50 border border-slate-100 rounded-[2rem] p-8 mb-10 text-left">
          <h4 className="text-[10px] font-black uppercase tracking-widest text-indigo-600 mb-4">Connection Details</h4>
          <ul className="space-y-3 text-sm text-slate-600 font-medium">
            <li className="flex gap-3 items-start">
              <span className="w-5 h-5 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center shrink-0 text-[10px]">✓</span>
              Runs Gemini 3 Pro for deep analysis
            </li>
            <li className="flex gap-3 items-start">
              <span className="w-5 h-5 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center shrink-0 text-[10px]">✓</span>
              Secure direct-to-API communication
            </li>
          </ul>
        </div>
        <button 
          onClick={handleConnect}
          className="w-full py-6 bg-slate-900 text-white rounded-[2.5rem] text-xl font-black hover:bg-slate-800 transition-all shadow-xl orbitron-heading mb-6"
        >
          CONNECT GEMINI API
        </button>
        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
          Paid API key from GCP project required. <br/>
          <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" rel="noopener noreferrer" className="text-indigo-600 underline underline-offset-4">Learn about billing</a>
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
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  const [globalSearch, setGlobalSearch] = useState('');
  const [past, setPast] = useState<AppSnapshot[]>([]);
  const [future, setFuture] = useState<AppSnapshot[]>([]);

  const recordState = useCallback((newDashboardItems?: DashboardItem[], newSearch?: string) => {
    const currentSnapshot: AppSnapshot = {
      dashboardItems: newDashboardItems ?? dashboardItems,
      globalSearch: newSearch ?? globalSearch
    };
    setPast(prev => {
      const last = prev[prev.length - 1];
      if (last && 
          JSON.stringify(last.dashboardItems) === JSON.stringify(currentSnapshot.dashboardItems) && 
          last.globalSearch === currentSnapshot.globalSearch) {
        return prev;
      }
      return [...prev, currentSnapshot].slice(-50);
    });
    setFuture([]);
  }, [dashboardItems, globalSearch]);

  const undo = () => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const currentSnapshot: AppSnapshot = { dashboardItems, globalSearch };
    setFuture(prev => [currentSnapshot, ...prev]);
    setPast(prev => prev.slice(0, prev.length - 1));
    setDashboardItems(previous.dashboardItems);
    setGlobalSearch(previous.globalSearch);
  };

  const redo = () => {
    if (future.length === 0) return;
    const next = future[0];
    const currentSnapshot: AppSnapshot = { dashboardItems, globalSearch };
    setPast(prev => [...prev, currentSnapshot]);
    setFuture(prev => prev.slice(1));
    setDashboardItems(next.dashboardItems);
    setGlobalSearch(next.globalSearch);
  };

  const searchTimeoutRef = useRef<number | null>(null);
  useEffect(() => {
    if (searchTimeoutRef.current) window.clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = window.setTimeout(() => {
      const lastPast = past[past.length - 1];
      if (!lastPast || lastPast.globalSearch !== globalSearch) {
         setPast(prev => {
            const last = prev[prev.length - 1];
            if (last && last.globalSearch === globalSearch) return prev;
            return [...prev, { dashboardItems, globalSearch }].slice(-50);
         });
         setFuture([]);
      }
    }, 1000);
    return () => {
      if (searchTimeoutRef.current) window.clearTimeout(searchTimeoutRef.current);
    };
  }, [globalSearch, dashboardItems, past]);

  const [activePalette, setActivePalette] = useState<keyof typeof PALETTES>('indigo');
  const [customColors, setCustomColors] = useState<string[]>(PALETTES.indigo);
  const [isRawPreviewOpen, setIsRawPreviewOpen] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const geminiService = useRef(new GeminiDataService());

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dashboardItems));
  }, [dashboardItems]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isAnalyzing]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');
    const reader = new FileReader();

    reader.onload = async (event) => {
      try {
        let parsedData: any[];
        if (isExcel) {
          const data = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          parsedData = XLSX.utils.sheet_to_json(worksheet);
        } else {
          const text = event.target?.result as string;
          parsedData = parseCSV(text);
        }

        const dataSummary = generateSummary(parsedData);
        setData(parsedData);
        setSummary(dataSummary);
        setGlobalSearch('');
        setIsAnalyzing(true);
        setActiveTab('chat');
        
        const initialResult = await geminiService.current.getInitialInsights(dataSummary);
        const welcomeMessage: Message = {
          id: Date.now().toString(),
          role: 'assistant',
          content: initialResult.answer,
          timestamp: Date.now(),
          data: initialResult
        };
        setMessages([welcomeMessage]);
      } catch (err: any) {
        setMessages([{
          id: Date.now().toString(),
          role: 'assistant',
          content: "System initialized. How can Datvam assist with your data today?",
          timestamp: Date.now(),
        }]);
      } finally {
        setIsAnalyzing(false);
      }
    };

    if (isExcel) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
  };

  const handleSendMessage = async (query?: string) => {
    const textToSend = query || input;
    if (!textToSend.trim() || !summary) return;
    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: textToSend,
      timestamp: Date.now()
    };
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsAnalyzing(true);
    setActiveTab('chat');
    try {
      const history = messages.map(m => ({
        role: m.role,
        parts: [{ text: m.content }]
      }));
      const response = await geminiService.current.analyzeDataset(summary, textToSend, history);
      const aiMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: response.answer,
        timestamp: Date.now(),
        data: response
      };
      setMessages(prev => [...prev, aiMessage]);
    } catch (err: any) {
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: 'assistant',
        content: `Datvam encountered a processing hurdle. Please refine your query or try again.`,
        timestamp: Date.now(),
      }]);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const processedData = useMemo(() => {
    if (!data) return [];
    if (!globalSearch.trim()) return data;
    const orGroups = globalSearch.split(/\s+OR\s+/i);
    return data.filter(row => {
      return orGroups.some(group => {
        const tokens = group.match(/[^\s"]+|"([^"]*)"/g) || [];
        if (tokens.length === 0) return true;
        let isAndValid = true;
        let skipNext = false;
        for (let i = 0; i < tokens.length; i++) {
          if (skipNext) { skipNext = false; continue; }
          let token = tokens[i].replace(/^"|"$/g, '');
          let isNot = false;
          if (token.toUpperCase() === 'AND') continue;
          if (token.toUpperCase() === 'NOT') {
            isNot = true;
            if (i + 1 < tokens.length) {
              token = tokens[i + 1].replace(/^"|"$/g, '');
              skipNext = true;
            } else { continue; }
          } else if (token.startsWith('-')) {
            isNot = true;
            token = token.substring(1);
          }
          let matchesToken = false;
          const colonIndex = token.indexOf(':');
          if (colonIndex > 0) {
            const colName = token.substring(0, colonIndex);
            let searchVal = token.substring(colonIndex + 1);
            const actualCol = Object.keys(row).find(k => k.toLowerCase() === colName.toLowerCase());
            if (actualCol) {
              const rowVal = row[actualCol];
              if (searchVal.startsWith('>') || searchVal.startsWith('<') || searchVal.startsWith('=')) {
                const op = searchVal[0];
                const numSearch = parseFloat(searchVal.substring(1));
                const numRow = parseFloat(rowVal);
                if (!isNaN(numSearch) && !isNaN(numRow)) {
                  if (op === '>') matchesToken = numRow > numSearch;
                  else if (op === '<') matchesToken = numRow < numSearch;
                  else if (op === '=') matchesToken = numRow === numSearch;
                }
              } else {
                matchesToken = String(rowVal).toLowerCase().includes(searchVal.toLowerCase());
              }
            }
          } else {
            matchesToken = Object.values(row).some(v => 
              String(v).toLowerCase().includes(token.toLowerCase())
            );
          }
          if (isNot) matchesToken = !matchesToken;
          if (!matchesToken) { isAndValid = false; break; }
        }
        return isAndValid;
      });
    });
  }, [data, globalSearch]);

  const addToDashboard = (item: ChartConfig | AIInsight, type: 'chart' | 'insight') => {
    const title = type === 'chart' ? (item as ChartConfig).title : (item as AIInsight).title;
    if (dashboardItems.some(i => i.title === title)) return;
    recordState(); 
    setDashboardItems(prev => [...prev, { id: Date.now().toString(), title, type, data: item }]);
  };

  const removeFromDashboard = (id: string) => {
    recordState();
    setDashboardItems(prev => prev.filter(item => item.id !== id));
  };

  if (!isConnected) return <ConnectionGate onConnected={() => setIsConnected(true)} />;

  return (
    <div className="flex h-screen bg-white text-slate-900 overflow-hidden">
      <aside className="w-20 lg:w-72 bg-slate-50 border-r border-slate-100 flex flex-col py-10 shrink-0 z-50">
        <div className="px-8 mb-16 flex items-center gap-4">
          <div className="w-11 h-11 bg-slate-900 rounded-2xl flex items-center justify-center shadow-lg">
             <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <path d="M12 2L2 22h20L12 2z" />
             </svg>
          </div>
          <div className="hidden lg:block">
            <h1 className="text-lg font-black tracking-tighter orbitron-heading">Datvam</h1>
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Intelligence</span>
          </div>
        </div>
        <nav className="flex-1 px-4 space-y-2">
          <SidebarLink active={activeTab === 'chat'} onClick={() => setActiveTab('chat')} icon={<ChatIcon />} label="Analysis Hub" />
          <SidebarLink active={activeTab === 'insights'} onClick={() => setActiveTab('insights')} icon={<InsightIcon />} label="Findings" />
          <SidebarLink active={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} icon={<DashboardIcon />} label="Board" />
          <SidebarLink active={activeTab === 'data'} onClick={() => setActiveTab('data')} icon={<TableIcon />} label="Dataset" />
        </nav>
        <div className="px-4 mt-auto">
          <button 
            onClick={() => setIsTipsModalOpen(true)}
            className="w-full flex items-center gap-5 px-6 py-4 rounded-2xl transition-all group text-slate-400 hover:text-slate-900 hover:bg-white"
          >
            <div className="transition-transform duration-300 group-hover:scale-110">
              <TipsIcon />
            </div>
            <span className="hidden lg:inline text-[10px] font-black uppercase tracking-widest opacity-60 group-hover:opacity-100">Quick Tips</span>
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 bg-white overflow-hidden relative">
        <header className="h-24 border-b border-slate-100 flex items-center justify-between px-10 shrink-0 bg-white/95 glass-blur z-40">
          <h2 className="text-2xl font-black orbitron-heading">
            {activeTab === 'chat' ? "Analysis Hub" : activeTab === 'insights' ? "Findings" : activeTab === 'dashboard' ? "Board" : "Dataset"}
          </h2>
          <div className="flex items-center gap-6">
            {data && (
              <div className="flex items-center bg-slate-50 p-1 rounded-2xl border border-slate-100 shadow-sm">
                <button onClick={undo} disabled={past.length === 0} className={`w-10 h-10 flex items-center justify-center rounded-xl transition-colors ${past.length === 0 ? 'text-slate-200 cursor-not-allowed' : 'text-slate-600 hover:bg-white'}`}><UndoIcon /></button>
                <button onClick={redo} disabled={future.length === 0} className={`w-10 h-10 flex items-center justify-center rounded-xl transition-colors ${future.length === 0 ? 'text-slate-200 cursor-not-allowed' : 'text-slate-600 hover:bg-white'}`}><RedoIcon /></button>
              </div>
            )}
            <div className="hidden md:flex items-center gap-2 bg-slate-50 p-2 rounded-2xl border border-slate-100">
              {Object.entries(PALETTES).map(([name, colors]) => (
                <button key={name} onClick={() => { setActivePalette(name as keyof typeof PALETTES); setCustomColors(colors); }} className={`w-8 h-8 rounded-xl flex items-center justify-center transition-transform hover:scale-110 ${activePalette === name ? 'bg-white shadow-sm ring-1 ring-slate-200' : ''}`}>
                  <div className="w-5 h-5 rounded-full overflow-hidden flex rotate-45 border border-slate-100">
                    <div style={{ backgroundColor: colors[0] }} className="flex-1"></div>
                    <div style={{ backgroundColor: colors[1] }} className="flex-1"></div>
                  </div>
                </button>
              ))}
            </div>
            <button 
              onClick={() => fileInputRef.current?.click()} 
              className={`
                rounded-2xl flex items-center justify-center font-bold transition-all shadow-sm
                ${!data 
                  ? 'bg-slate-900 text-white px-8 py-3 hover:bg-slate-800' 
                  : 'w-12 h-12 bg-slate-100 hover:bg-slate-200'
                }
              `}
            >
              {!data ? 'UPLOAD DATA' : <PlusIcon />}
            </button>
            <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept=".csv,.xlsx,.xls" />
          </div>
        </header>

        <div className="flex-1 overflow-hidden flex flex-col relative bg-white">
          {!data ? <WelcomeScreen onUpload={() => fileInputRef.current?.click()} /> : (
            <>
              {activeTab === 'chat' && (
                <div className="flex-1 flex flex-col overflow-hidden">
                  <div className="flex-1 overflow-y-auto p-10 space-y-12 pb-32 custom-scrollbar">
                    {messages.map((m) => <ChatBubble key={m.id} message={m} data={data} palette={customColors} onSuggest={handleSendMessage} onAddToDashboard={addToDashboard} />)}
                    {isAnalyzing && <LoadingBubble />}
                    <div ref={chatEndRef} />
                  </div>
                  <div className="absolute bottom-0 left-0 right-0 p-8 bg-gradient-to-t from-white via-white/95 to-transparent z-10">
                    <div className="max-w-4xl mx-auto flex gap-4">
                      <div className="flex-1 relative">
                        <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} placeholder="Analyze your dataset structure..." className="w-full px-8 py-5 bg-white border border-slate-200 rounded-[2rem] outline-none shadow-xl focus:border-slate-400 text-sm font-medium pr-24" />
                        <button onClick={() => handleSendMessage()} disabled={!input.trim() || isAnalyzing} className="absolute right-3 top-3 bottom-3 px-6 bg-slate-900 text-white rounded-[1.5rem] flex items-center justify-center disabled:opacity-20 transition-all shadow-md"><SendIcon /></button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'data' && (
                <div className="flex-1 flex flex-col overflow-hidden bg-white">
                  <div className="px-10 py-8 flex flex-col gap-6 shrink-0 border-b border-slate-50">
                    <div className="flex items-center justify-between">
                       <h3 className="font-black text-xl orbitron-heading">DATA INSPECTOR</h3>
                       <div className="flex gap-3">
                          <button onClick={() => setExplorerView('records')} className={`text-[10px] font-black uppercase tracking-widest ${explorerView === 'records' ? 'text-indigo-600 underline underline-offset-4' : 'text-slate-400'}`}>Records</button>
                          <button onClick={() => setExplorerView('stats')} className={`text-[10px] font-black uppercase tracking-widest ${explorerView === 'stats' ? 'text-indigo-600 underline underline-offset-4' : 'text-slate-400'}`}>Stats</button>
                          <div className="w-px h-6 bg-slate-100 mx-2"></div>
                          <button onClick={() => setIsRawPreviewOpen(!isRawPreviewOpen)} className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors ${isRawPreviewOpen ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>Raw Code</button>
                       </div>
                    </div>
                    {isRawPreviewOpen && <div className="bg-slate-900 rounded-[2rem] p-6 max-h-64 overflow-auto custom-scrollbar text-emerald-400 font-mono text-[10px] whitespace-pre shadow-inner">{JSON.stringify(data?.slice(0, 5), null, 2)}</div>}
                    {explorerView === 'records' && <div className="relative"><input type="text" placeholder="Live record filtering..." value={globalSearch} onChange={(e) => setGlobalSearch(e.target.value)} className="w-full pl-6 pr-8 py-5 bg-slate-50 border-none rounded-[2rem] text-sm outline-none font-bold" /></div>}
                  </div>
                  <div className="flex-1 overflow-auto px-10 pb-10 custom-scrollbar">
                    {explorerView === 'records' ? (
                      <div className="rounded-[2rem] border border-slate-50 shadow-sm overflow-hidden bg-white">
                        <table className="w-full text-left border-separate border-spacing-0">
                          <thead className="sticky top-0 bg-white z-10"><tr>{summary?.columns.map(col => <th key={col.name} className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100 bg-white/95">{col.name}</th>)}</tr></thead>
                          <tbody className="divide-y divide-slate-50">{processedData.slice(0, 50).map((row, i) => <tr key={i} className="hover:bg-slate-50 transition-colors">{summary?.columns.map(col => <td key={col.name} className="px-6 py-4 text-xs font-bold text-slate-700 whitespace-nowrap"><HighlightText text={String(row[col.name])} search={globalSearch} /></td>)}</tr>)}</tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {summary?.columns.map(col => (
                          <div key={col.name} className="bg-slate-50/50 border border-slate-100 rounded-[2rem] p-8 transition-all hover:bg-white hover:shadow-lg group">
                             <h4 className="text-[10px] font-black uppercase tracking-widest mb-4 group-hover:text-indigo-600 transition-colors">{col.name}</h4>
                             <div className="text-xs text-slate-500 space-y-2">
                               <div className="flex justify-between"><span>TYPE</span><span className="font-bold text-slate-800">{col.type}</span></div>
                               <div className="flex justify-between"><span>UNIQUES</span><span className="font-bold text-slate-800">{col.uniqueCount}</span></div>
                               {col.type === 'number' && <div className="flex justify-between"><span>MEAN</span><span className="font-bold text-slate-800">{col.mean?.toFixed(2)}</span></div>}
                             </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'insights' && (
                <div className="flex-1 overflow-y-auto p-10 max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-10 pb-20 custom-scrollbar">
                  {messages.filter(m => m.role === 'assistant' && m.data?.insights).flatMap(m => m.data?.insights || []).map((insight, idx) => <InsightCard key={idx} insight={insight} data={data} palette={customColors} onAddToDashboard={(i) => addToDashboard(i, 'insight')} />)}
                </div>
              )}

              {activeTab === 'dashboard' && (
                <div className="flex-1 overflow-y-auto p-10 max-w-7xl mx-auto pb-20 custom-scrollbar">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                    {dashboardItems.map(item => (
                      <div key={item.id} className="relative group">
                        <button onClick={() => removeFromDashboard(item.id)} className="absolute -top-3 -right-3 z-30 w-10 h-10 bg-white border border-slate-200 text-slate-400 rounded-2xl flex items-center justify-center opacity-0 group-hover:opacity-100 shadow-xl transition-all hover:text-rose-500"><CloseIcon /></button>
                        {item.type === 'chart' ? <Visualizer config={item.data as ChartConfig} data={data} colors={customColors} /> : <InsightCard insight={item.data as AIInsight} data={data} palette={customColors} isDashboardView />}
                      </div>
                    ))}
                    <div className="bg-slate-900 border border-slate-800 rounded-[3rem] p-10 shadow-2xl flex flex-col items-center justify-center text-center group overflow-hidden relative min-h-[350px]">
                      <div className="absolute top-6 right-6 px-4 py-1.5 bg-indigo-600 text-white text-[9px] font-black uppercase tracking-[0.2em] rounded-full animate-pulse shadow-lg">BETA v0.9</div>
                      <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center mb-8 group-hover:rotate-12 transition-transform">
                        <svg className="w-10 h-10 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                      </div>
                      <h3 className="text-white text-xl font-black orbitron-heading mb-4 tracking-widest">PROJECTION CORE</h3>
                      <p className="text-slate-400 text-xs font-medium max-w-xs leading-relaxed mb-10">Advanced forecasting models and correlation discovery engines are being calibrated for your dataset architecture.</p>
                      <div className="flex items-center gap-4">
                        <span className="text-[10px] font-black uppercase tracking-[0.5em] text-indigo-500">INCOMING SOON</span>
                        <div className="flex gap-2"><div className="w-2 h-2 rounded-full bg-indigo-500/30"></div><div className="w-2 h-2 rounded-full bg-indigo-500/60"></div><div className="w-2 h-2 rounded-full bg-indigo-500/90"></div></div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Tips Modal */}
      {isTipsModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
          <div 
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-md transition-opacity"
            onClick={() => setIsTipsModalOpen(false)}
          ></div>
          <div className="relative bg-white w-full max-w-2xl rounded-[3rem] shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-300">
            <div className="px-10 py-8 border-b border-slate-50 flex items-center justify-between">
              <h3 className="text-2xl font-black orbitron-heading tracking-tight">Best Practices</h3>
              <button 
                onClick={() => setIsTipsModalOpen(false)}
                className="w-10 h-10 bg-slate-50 text-slate-400 rounded-xl flex items-center justify-center hover:bg-slate-100 transition-colors"
              >
                <CloseIcon />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-10 custom-scrollbar space-y-8">
              <TipSection 
                title="Data Preparation"
                items={[
                  "CSV & Excel Supported: Upload .csv, .xlsx, or .xls files directly.",
                  "Sheet Detection: For Excel, we automatically process the first active sheet.",
                  "Consistency is key: Date formats should be uniform for better parsing.",
                  "Remove redundant empty columns or rows before uploading."
                ]}
              />
              <TipSection 
                title="Querying Datvam"
                items={[
                  "Be specific: Mention column names directly in your questions.",
                  "Use statistical keywords: Ask for 'correlation', 'outliers', or 'growth trends'.",
                  "Iterative Analysis: Use follow-up questions to drill down into specifics."
                ]}
              />
              <TipSection 
                title="Visualizations"
                items={[
                  "Add to Board: Click the '+' icon on any chart to save it for your final report.",
                  "Chart Variety: If you want a specific style, just ask: 'Show me a scatter plot of X vs Y'.",
                  "Aggregate Data: Large datasets are auto-aggregated for clarity; you can ask for 'total' or 'average'."
                ]}
              />
            </div>
            <div className="px-10 py-8 bg-slate-50/50 flex justify-end">
              <button 
                onClick={() => setIsTipsModalOpen(false)}
                className="px-8 py-3 bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg hover:bg-slate-800 transition-all"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const TipSection: React.FC<{ title: string; items: string[] }> = ({ title, items }) => (
  <div>
    <h4 className="text-[11px] font-black uppercase tracking-[0.2em] text-indigo-600 mb-4">{title}</h4>
    <ul className="space-y-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-4 text-sm text-slate-600 font-medium leading-relaxed">
          <span className="w-1.5 h-1.5 rounded-full bg-slate-200 mt-2 shrink-0"></span>
          {item}
        </li>
      ))}
    </ul>
  </div>
);

const SidebarLink: React.FC<{ active: boolean; onClick: () => void; icon: React.ReactNode; label: string }> = ({ active, onClick, icon, label }) => (
  <button onClick={onClick} className={`w-full flex items-center gap-5 px-6 py-4 rounded-2xl transition-all group ${active ? 'bg-slate-900 text-white shadow-xl' : 'text-slate-400 hover:text-slate-900 hover:bg-white'}`}>
    <div className={`transition-transform duration-300 ${active ? 'scale-110' : 'group-hover:translate-x-1'}`}>{icon}</div>
    <span className={`hidden lg:inline text-[10px] font-black uppercase tracking-widest ${active ? 'opacity-100' : 'opacity-60 group-hover:opacity-100'}`}>{label}</span>
  </button>
);

const ChatBubble: React.FC<{ message: Message; data: any[]; palette: string[]; onSuggest: (q: string) => void; onAddToDashboard: (item: ChartConfig | AIInsight, type: 'chart' | 'insight') => void; }> = ({ message, data, palette, onSuggest, onAddToDashboard }) => (
  <div className={`flex flex-col ${message.role === 'user' ? 'items-end' : 'items-start'} gap-4 animate-in slide-in-from-bottom-2`}>
    <div className={`max-w-[80%] px-8 py-5 rounded-[2.5rem] text-sm leading-relaxed font-medium shadow-sm border transition-all ${message.role === 'user' ? 'bg-slate-900 text-white rounded-tr-none border-slate-900' : 'bg-white text-slate-800 rounded-tl-none border-slate-100'}`}>{message.content}</div>
    {message.data?.visualizations?.map((viz, idx) => (
      <div key={idx} className="w-full relative group transition-all hover:scale-[1.01]">
        <button onClick={() => onAddToDashboard(viz, 'chart')} className="absolute top-6 right-6 z-10 w-10 h-10 bg-white border border-slate-100 rounded-2xl opacity-0 group-hover:opacity-100 shadow-xl transition-all hover:scale-110"><PlusIcon /></button>
        <Visualizer config={viz} data={data} colors={palette} />
      </div>
    ))}
    {message.data?.suggestedNextQuestions && <div className="flex flex-wrap gap-2 mt-4">{message.data.suggestedNextQuestions.map((q, idx) => <button key={idx} onClick={() => onSuggest(q)} className="px-5 py-2.5 bg-white text-slate-500 rounded-full text-[10px] font-black uppercase tracking-widest border border-slate-100 hover:text-slate-900 hover:border-slate-300 transition-all shadow-sm">{q}</button>)}</div>}
  </div>
);

const InsightCard: React.FC<{ insight: AIInsight; data: any[]; palette: string[]; onAddToDashboard?: (item: AIInsight) => void; isDashboardView?: boolean; }> = ({ insight, data, palette, onAddToDashboard, isDashboardView }) => (
  <div className={`bg-white border border-slate-100 rounded-[3rem] p-10 shadow-sm group transition-all hover:shadow-xl ${isDashboardView ? 'h-full' : ''}`}>
    <div className="flex items-center justify-between mb-8">
      <div className="flex items-center gap-4">
        <div className={`w-3 h-3 rounded-full ${insight.priority === 'high' ? 'bg-rose-500 animate-pulse' : 'bg-emerald-400'}`}></div>
        <h3 className="text-xl font-black orbitron-heading leading-none tracking-tighter truncate max-w-[250px]">{insight.title}</h3>
      </div>
      {!isDashboardView && onAddToDashboard && <button onClick={() => onAddToDashboard(insight)} className="w-12 h-12 bg-slate-50 rounded-2xl flex items-center justify-center text-slate-300 hover:text-slate-900 opacity-0 group-hover:opacity-100 shadow-sm transition-all"><PlusIcon /></button>}
    </div>
    <p className="text-sm text-slate-500 mb-10 leading-relaxed font-medium">{insight.description}</p>
    {insight.chartSuggestion && <div className="mt-auto"><Visualizer config={insight.chartSuggestion} data={data} colors={palette} /></div>}
  </div>
);

const WelcomeScreen: React.FC<{ onUpload: () => void }> = ({ onUpload }) => (
  <div className="h-full flex flex-col items-center justify-center text-center p-12 max-w-2xl mx-auto">
    <div className="w-32 h-32 bg-slate-900 rounded-[3rem] flex items-center justify-center mb-12 shadow-2xl animate-in zoom-in-50">
       <svg className="w-16 h-16 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M12 2L2 22h20L12 2z" />
       </svg>
    </div>
    <h2 className="text-6xl font-black text-slate-900 mb-8 tracking-tighter leading-[0.9] orbitron-heading">DATVAM ANALYTICS</h2>
    <p className="text-lg text-slate-400 mb-12 font-medium leading-relaxed max-w-md">Plug in your CSV or Excel workbook to activate Datvam's core analysis engine. Discovery and visualization at the speed of thought.</p>
    <button 
      onClick={onUpload} 
      className="px-16 py-6 bg-slate-900 text-white rounded-[2.5rem] text-xl font-black hover:bg-slate-800 hover:scale-105 transition-all shadow-2xl tracking-tight uppercase orbitron-heading"
    >
      GET STARTED
    </button>
  </div>
);

const LoadingBubble = () => (
  <div className="bg-slate-50 px-8 py-5 rounded-[2.5rem] rounded-tl-none border border-slate-100 flex items-center gap-4 animate-pulse">
    <div className="flex gap-2">{[0, 0.2, 0.4].map(d => <div key={d} className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: `${d}s` }}></div>)}</div>
    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">DATVAM IS THINKING</span>
  </div>
);

const ChatIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" /></svg>;
const InsightIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>;
const DashboardIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>;
const TableIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" /></svg>;
const SendIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>;
const PlusIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M12 6v6m0 0v6m0-6h6m-6 0H6" /></svg>;
const CloseIcon = () => <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" /></svg>;
const UndoIcon = () => <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>;
const RedoIcon = () => <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M21 10H11a8 8 0 00-8 8v2m18-10l-6 6m6-6l-6-6" /></svg>;
const TipsIcon = () => <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" /></svg>;

export default App;
