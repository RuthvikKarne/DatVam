
import { GoogleGenAI, Type } from "@google/genai";
import { DatasetSummary, AnalysisResponse } from "../types";

export class GeminiDataService {
  constructor() {}

  private async sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async analyzeDataset(summary: DatasetSummary, query: string, history: any[] = [], retries = 2): Promise<AnalysisResponse> {
    // Create new client right before the call as per API selection guidelines
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const model = 'gemini-3-pro-preview';
    
    // We send statistical metadata so the AI understands the WHOLE dataset, not just the preview rows.
    const columnMeta = summary.columns.map(c => {
      let stats = `Type: ${c.type}, Uniques: ${c.uniqueCount}, Nulls: ${c.nullCount}`;
      if (c.type === 'number') stats += `, Min: ${c.min}, Max: ${c.max}, Mean: ${c.mean?.toFixed(2)}`;
      if (c.topValues) stats += `, Top Values: ${c.topValues.map(v => `${v.value}(${v.count})`).join(', ')}`;
      return `${c.name} [${stats}]`;
    }).join('\n');

    const systemInstruction = `
      You are Datvam, a senior AI Data Scientist.
      Your task is to answer user questions about their dataset with high precision.
      
      DATASET OVERVIEW:
      - Total Rows: ${summary.rowCount}
      - Columns:
      ${columnMeta}
      
      GUIDELINES FOR LARGE DATASETS:
      1. Use the provided statistics (Means, Top Values, Ranges) to reason about the entire dataset.
      2. If a user asks for a specific "answer" (e.g. "What is the total sales?"), calculate it mentally based on the Mean and RowCount if exact data isn't in the preview, or inform the user how to find it.
      3. Your 'answer' field should be a thorough textual explanation of your findings.
      4. For visualizations: If the data is large, suggest an 'aggregate' (sum, avg, count) in the ChartConfig.
      5. xAxis and yAxis MUST exist in the column list.
      
      RESPONSE FORMAT:
      You must ALWAYS return valid JSON. Even if you cannot find a chart, return an empty array for visualizations.
    `;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        answer: { type: Type.STRING, description: "Detailed response to the user's question." },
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
          }
        });

        const text = response.text;
        if (!text) throw new Error("Empty response from AI engine");
        return JSON.parse(text);
      } catch (e: any) {
        lastError = e;
        const errorMessage = e?.message || String(e);
        console.warn(`Gemini Request Attempt ${attempt + 1} Failed:`, errorMessage);
        
        if ((errorMessage.includes('500') || errorMessage.includes('INTERNAL')) && attempt < retries) {
          await this.sleep(Math.pow(2, attempt) * 1000);
          continue;
        }
        throw e;
      }
    }
    throw lastError;
  }

  async getInitialInsights(summary: DatasetSummary): Promise<AnalysisResponse> {
    return this.analyzeDataset(summary, "Based on the full statistical profile of this dataset, provide a high-level executive summary and identify the top 3 most interesting trends.");
  }
}
