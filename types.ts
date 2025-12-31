
export interface ColumnProfile {
  name: string;
  type: 'string' | 'number' | 'date' | 'boolean';
  uniqueCount: number;
  nullCount: number;
  // For numbers
  count?: number; // non-null count
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  stdDev?: number;
  // For categories
  topValues?: { value: string; count: number }[];
  sample: any[];
}

export interface DatasetSummary {
  rowCount: number;
  columnCount: number;
  columns: ColumnProfile[];
  preview: any[];
}

export interface ChartConfig {
  type: 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'heatmap' | 'box';
  title: string;
  xAxis: string;
  yAxis: string;
  aggregate?: 'sum' | 'avg' | 'count' | 'min' | 'max';
  valueField?: string;
  categoryField?: string;
  colors?: string[];
}

export interface AIInsight {
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high';
  chartSuggestion?: ChartConfig;
}

export interface DashboardItem {
  id: string;
  title: string;
  type: 'chart' | 'insight';
  data: ChartConfig | AIInsight;
}

export interface AnalysisResponse {
  answer: string;
  insights: AIInsight[];
  visualizations: ChartConfig[];
  suggestedNextQuestions: string[];
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  data?: AnalysisResponse;
}
