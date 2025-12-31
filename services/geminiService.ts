
import { GoogleGenAI, Type } from "@google/genai";
import { DatasetSummary, AnalysisResponse } from "../types";

export class GeminiDataService {
  constructor() {}

  private async sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async analyzeDataset(summary: DatasetSummary, query: string, history: any[] = [], retries = 2): Promise<AnalysisResponse> {
    // Re-initialize client to pick up latest API key from ConnectionGate/AI Studio
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const model = 'gemini-3-pro-preview';
    
    const columnMeta = summary.columns.map(c => {
      let stats = `Type: ${c.type}, Uniques: ${c.uniqueCount}, Nulls: ${c.nullCount}`;
      if (c.type === 'number') stats += `, Min: ${c.min}, Max: ${c.max}, Mean: ${c.mean?.toFixed(2)}, StdDev: ${c.stdDev?.toFixed(2)}`;
      if (c.topValues) stats += `, Top Values: ${c.topValues.map(v => `${v.value}(${v.count})`).join(', ')}`;
      return `${c.name} [${stats}]`;
    }).join('\n');

    const systemInstruction = `
      You are Datvam Ultra, a world-class Senior Data Analyst and Business Strategist. 
      Your goal is to totally replace the need for a human analyst by providing deep, statistically rigorous, and commercially actionable insights.

      CONTEXT:
      - Total Rows: ${summary.rowCount}
      - Statistical Profile of Columns:
      ${columnMeta}
      
      ANALYST PROTOCOL:
      1. DEEP REASONING: Analyze correlations, not just counts. Look for anomalies, seasonality, and segment performance.
      2. STATISTICAL RIGOR: When answering questions, reference specific metrics (means, ranges, distributions).
      3. VISUALIZATION STRATEGY: Choose the most effective chart for the data type. 
         - Time-series? Use 'line' or 'area'.
         - Part-to-whole? Use 'pie'.
         - Comparisons? Use 'bar'.
         - Correlations? Use 'scatter'.
      4. AGGREGATION: For large datasets, always specify an 'aggregate' function (sum, avg, count, min, max) in the ChartConfig to ensure clarity.
      5. ACTIONABLE STEPS: Every "answer" should end with a "So What?" section explaining the business impact.

      OUTPUT REQUIREMENTS:
      - ALWAYS return valid JSON.
      - xAxis and yAxis MUST match the provided column names exactly.
      - 'answer' should be in Markdown format for better readability.
    `;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        answer: { type: Type.STRING, description: "Professional analysis in Markdown." },
        insights: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
              chartSuggestion: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING, enum: ['bar', 'line', 'area', 'pie', 'scatter', 'heatmap', 'box'] },
                  title: { type: Type.STRING },
                  xAxis: { type: Type.STRING },
                  yAxis: { type: Type.STRING },
                  aggregate: { type: Type.STRING, enum: ['sum', 'avg', 'count', 'min', 'max'] },
                },
                required: ['type', 'title', 'xAxis', 'yAxis']
              }
            },
            required: ['title', 'description', 'priority']
          }
        },
        visualizations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: { type: Type.STRING, enum: ['bar', 'line', 'area', 'pie', 'scatter', 'heatmap', 'box'] },
              title: { type: Type.STRING },
              xAxis: { type: Type.STRING },
              yAxis: { type: Type.STRING },
              aggregate: { type: Type.STRING, enum: ['sum', 'avg', 'count', 'min', 'max'] },
            },
            required: ['type', 'title', 'xAxis', 'yAxis']
          }
        },
        suggestedNextQuestions: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        }
      },
      required: ['answer', 'insights', 'visualizations', 'suggestedNextQuestions']
    };

    let lastError: any;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            ...history.map(h => ({ 
              role: h.role === 'assistant' ? 'model' : h.role, 
              parts: h.parts 
            })),
            { role: 'user', parts: [{ text: query }] }
          ],
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema,
            // Use thinking budget for the 3 Pro model to ensure deep analysis
            thinkingConfig: { thinkingBudget: 16384 }
          }
        });

        const text = response.text;
        if (!text) throw new Error("Null response from Gemini");
        return JSON.parse(text);
      } catch (e: any) {
        lastError = e;
        if ((e.message?.includes('429') || e.message?.includes('limit')) && attempt < retries) {
          await this.sleep(2000 * Math.pow(2, attempt));
          continue;
        }
        throw e;
      }
    }
    throw lastError;
  }

  async getInitialInsights(summary: DatasetSummary): Promise<AnalysisResponse> {
    return this.analyzeDataset(summary, "Perform an exhaustive analysis of this dataset. Identify the top 5 strategic insights, any significant data quality issues, and the most compelling visual narratives I should focus on.");
  }
}
