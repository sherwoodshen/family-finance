import { GoogleGenAI } from "@google/genai";
import { Transaction, Budget } from '../types';

// Initialize the Google GenAI client with the API key from process.env.API_KEY.
// As per coding guidelines, we assume process.env.API_KEY is pre-configured and valid.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const getFinancialAdvice = async (
  transactions: Transaction[],
  budgets: Budget[],
  month: string
): Promise<string> => {
  if (!process.env.API_KEY) {
    return "API Key 未配置，无法获取智能建议。";
  }

  // Filter for current month to reduce token usage and relevancy
  const currentMonthTx = transactions.filter(t => t.date.startsWith(month));
  
  const prompt = `
    作为一位专业的家庭理财顾问，请根据以下家庭财务数据提供简短、温馨且具有建设性的中文建议（200字以内）。
    
    当前月份: ${month}
    预算设定: ${JSON.stringify(budgets)}
    本月收支记录: ${JSON.stringify(currentMonthTx)}
    
    请分析:
    1. 预算执行情况（是否有超支风险）。
    2. 支出结构是否合理。
    3. 一句鼓励的话。
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
    });
    return response.text || "暂时无法生成建议。";
  } catch (error) {
    console.error("Gemini API Error:", error);
    return "智能助手正在休息，请稍后再试。";
  }
};