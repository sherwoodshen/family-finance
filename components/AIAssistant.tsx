import React, { useState } from 'react';
import { Transaction, Budget } from '../types';
import { getFinancialAdvice } from '../services/geminiService';
import { GlassCard } from './GlassCard';
import { Sparkles, RefreshCw } from 'lucide-react';

interface AIAssistantProps {
  transactions: Transaction[];
  budgets: Budget[];
  currentMonth: string;
}

export const AIAssistant: React.FC<AIAssistantProps> = ({ transactions, budgets, currentMonth }) => {
  const [advice, setAdvice] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const handleGetAdvice = async () => {
    setLoading(true);
    const result = await getFinancialAdvice(transactions, budgets, currentMonth);
    setAdvice(result);
    setLoading(false);
  };

  return (
    <GlassCard className="bg-gradient-to-br from-indigo-50/40 to-purple-50/40 border-indigo-100/30">
      <div className="flex items-start gap-4">
        <div className="p-3 bg-gradient-to-br from-indigo-400 to-purple-500 rounded-2xl shadow-lg shadow-indigo-500/20 text-white">
          <Sparkles size={24} />
        </div>
        <div className="flex-1">
          <div className="flex justify-between items-center mb-2">
            <h3 className="font-bold text-indigo-900">智能理财顾问</h3>
            <button 
              onClick={handleGetAdvice}
              disabled={loading}
              className="text-xs flex items-center gap-1 bg-white/50 hover:bg-white/80 px-2 py-1 rounded-full transition-colors text-indigo-700 disabled:opacity-50"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              {advice ? '更新建议' : '获取建议'}
            </button>
          </div>
          
          <div className="text-sm text-gray-700 leading-relaxed bg-white/30 p-4 rounded-xl border border-white/40 min-h-[80px]">
             {loading ? (
               <div className="flex items-center gap-2 text-gray-500">
                 <span className="w-2 h-2 bg-indigo-400 rounded-full animate-bounce"></span>
                 <span className="w-2 h-2 bg-indigo-400 rounded-full animate-bounce delay-75"></span>
                 <span className="w-2 h-2 bg-indigo-400 rounded-full animate-bounce delay-150"></span>
                 思考中...
               </div>
             ) : advice ? (
               <p className="whitespace-pre-line">{advice}</p>
             ) : (
               <p className="text-gray-500 italic">点击“获取建议”，让我为您分析本月的财务状况。</p>
             )}
          </div>
        </div>
      </div>
    </GlassCard>
  );
};