
import React, { useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, ScatterChart, Scatter, ZAxis
} from 'recharts';
import { ChartConfig } from '../types';

interface VisualizerProps {
  config: ChartConfig;
  data: any[];
  colors?: string[];
}

const DEFAULT_COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6'];

const ErrorDisplay: React.FC<{ title: string; message: string; icon: React.ReactNode; variant?: 'warning' | 'error' | 'info'; }> = ({ title, message, icon, variant = 'info' }) => {
  const styles = {
    warning: 'bg-orange-50 border-orange-100 text-orange-800',
    error: 'bg-red-50 border-red-100 text-red-800',
    info: 'bg-slate-50 border-slate-200 text-slate-600'
  };
  return (
    <div className={`w-full h-80 rounded-xl border flex flex-col items-center justify-center p-6 text-center ${styles[variant]}`}>
      <div className="mb-3 opacity-80">{icon}</div>
      <h4 className="text-sm font-bold uppercase tracking-tight">{title}</h4>
      <p className="text-xs mt-2 max-w-[240px] leading-relaxed opacity-90">{message}</p>
    </div>
  );
};

export const Visualizer: React.FC<VisualizerProps> = ({ config, data, colors = DEFAULT_COLORS }) => {
  const activeColors = config.colors || colors;

  // AGGREGATION ENGINE for Large Datasets
  const processedData = useMemo(() => {
    if (!data || data.length === 0 || !config.xAxis || !config.yAxis) return [];

    // If aggregation is requested or data is large, group by X-Axis
    if (config.aggregate || data.length > 50) {
      const groups: Record<string, { val: number; count: number }> = {};
      const aggType = config.aggregate || 'sum';

      data.forEach(row => {
        const xKey = String(row[config.xAxis]);
        const yVal = Number(row[config.yAxis]);
        if (isNaN(yVal)) return;

        if (!groups[xKey]) groups[xKey] = { val: 0, count: 0 };
        
        if (aggType === 'sum') groups[xKey].val += yVal;
        else if (aggType === 'avg') { groups[xKey].val += yVal; groups[xKey].count += 1; }
        else if (aggType === 'max') groups[xKey].val = Math.max(groups[xKey].val, yVal);
        else if (aggType === 'min') groups[xKey].val = Math.min(groups[xKey].val, yVal);
        else if (aggType === 'count') groups[xKey].val += 1;
      });

      return Object.entries(groups).map(([x, stats]) => ({
        [config.xAxis]: x,
        [config.yAxis]: aggType === 'avg' ? stats.val / stats.count : stats.val
      })).sort((a, b) => {
        const valA = a[config.xAxis];
        const valB = b[config.xAxis];
        return isNaN(Number(valA)) ? String(valA).localeCompare(String(valB)) : Number(valA) - Number(valB);
      }).slice(0, 30); // Show top 30 categories for readability
    }

    return data;
  }, [data, config]);

  if (!config || processedData.length === 0) {
    return (
      <ErrorDisplay 
        title="Visual Profile Unavailable" 
        message="The AI engine is still calculating statistics or columns are incompatible for this specific visualization type." 
        icon={<svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
      />
    );
  }

  const renderChart = () => {
    try {
      const commonProps = {
        data: processedData,
        margin: { top: 10, right: 10, left: 0, bottom: 0 }
      };

      switch (config.type) {
        case 'bar':
          return (
            <BarChart {...commonProps}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey={config.xAxis} fontSize={10} tick={{ fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis fontSize={10} tick={{ fill: '#64748b' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
              <Bar dataKey={config.yAxis} fill={activeColors[0]} radius={[6, 6, 0, 0]} />
            </BarChart>
          );
        case 'line':
          return (
            <LineChart {...commonProps}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey={config.xAxis} fontSize={10} tick={{ fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis fontSize={10} tick={{ fill: '#64748b' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
              <Line type="monotone" dataKey={config.yAxis} stroke={activeColors[0]} strokeWidth={3} dot={{ r: 4, fill: activeColors[0], strokeWidth: 2, stroke: '#fff' }} activeDot={{ r: 6 }} />
            </LineChart>
          );
        case 'area':
          return (
            <AreaChart {...commonProps}>
              <defs>
                <linearGradient id="colorArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={activeColors[0]} stopOpacity={0.3}/>
                  <stop offset="95%" stopColor={activeColors[0]} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey={config.xAxis} fontSize={10} tick={{ fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis fontSize={10} tick={{ fill: '#64748b' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
              <Area type="monotone" dataKey={config.yAxis} stroke={activeColors[0]} strokeWidth={3} fillOpacity={1} fill="url(#colorArea)" />
            </AreaChart>
          );
        case 'pie':
          return (
            <PieChart>
              <Pie
                data={processedData}
                dataKey={config.yAxis}
                nameKey={config.xAxis}
                cx="50%" cy="50%"
                outerRadius={80}
                stroke="none"
              >
                {processedData.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={activeColors[index % activeColors.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend iconType="circle" wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
            </PieChart>
          );
        default:
          return <div className="flex items-center justify-center h-full text-slate-300 text-xs">Unsupported Visualization: {config.type}</div>;
      }
    } catch (err) {
      return <ErrorDisplay title="Processing Error" message="The data format caused a collision in the visual engine." variant="error" icon={<span>⚠️</span>} />;
    }
  };

  return (
    <div className="w-full h-80 bg-white rounded-[2rem] border border-slate-100 p-8 shadow-sm flex flex-col overflow-hidden transition-all hover:shadow-lg">
      <div className="flex items-center justify-between mb-6 shrink-0">
        <div className="flex flex-col">
          <h3 className="text-sm font-black text-slate-900 tracking-tight truncate max-w-[200px]">{config.title}</h3>
          {config.aggregate && <span className="text-[9px] text-indigo-500 font-black uppercase tracking-widest mt-0.5">Aggregated by {config.aggregate}</span>}
        </div>
        <div className="flex gap-1.5">
           <span className="w-2 h-2 rounded-full bg-slate-100"></span>
           <span className="w-2 h-2 rounded-full bg-slate-100"></span>
           <span className="w-2 h-2 rounded-full bg-slate-100"></span>
        </div>
      </div>
      <div className="flex-1 min-h-0 relative">
        <ResponsiveContainer width="100%" height="100%">
          {renderChart()}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
