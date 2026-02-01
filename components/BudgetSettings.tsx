import React, { useState } from 'react';
import { Budget } from '../types';
import { GlassCard } from './GlassCard';
import { Save, RotateCcw } from 'lucide-react';
import { DEFAULT_BUDGETS } from '../constants';

interface BudgetSettingsProps {
  budgets: Budget[];
  onSave: (budgets: Budget[]) => void;
  onClose: () => void;
}

export const BudgetSettings: React.FC<BudgetSettingsProps> = ({ budgets, onSave, onClose }) => {
  const [localBudgets, setLocalBudgets] = useState<Budget[]>(JSON.parse(JSON.stringify(budgets)));

  const handleBudgetChange = (category: string, val: string) => {
    const numVal = parseInt(val) || 0;
    setLocalBudgets(prev => 
      prev.map(b => b.category === category ? { ...b, limit: numVal } : b)
    );
  };

  const handleReset = () => {
    if(confirm('确定要重置为默认预算吗？')) {
      setLocalBudgets(JSON.parse(JSON.stringify(DEFAULT_BUDGETS)));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <GlassCard className="w-full max-w-lg max-h-[80vh] flex flex-col bg-white/90" title="年度预算设置">
        <div className="flex-1 overflow-y-auto pr-2 my-2 space-y-3">
            <p className="text-sm text-gray-500 mb-4">设置每个分类的年度预算上限，以便更好地控制支出。</p>
            {localBudgets.map((budget) => (
              <div key={budget.category} className="flex items-center justify-between p-3 bg-white/40 rounded-xl border border-white/50">
                <span className="font-medium text-gray-700 w-24">{budget.category}</span>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 text-sm">¥</span>
                  <input
                    type="number"
                    value={budget.limit}
                    onChange={(e) => handleBudgetChange(budget.category, e.target.value)}
                    className="w-32 px-3 py-1.5 bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-indigo-300 outline-none text-right font-mono"
                  />
                </div>
              </div>
            ))}
        </div>
        
        <div className="pt-4 border-t border-gray-200 flex gap-3">
          <button
             onClick={handleReset}
             className="px-4 py-2 flex items-center gap-2 text-gray-500 hover:text-gray-700 transition-colors"
          >
            <RotateCcw size={18} /> 重置
          </button>
          <div className="flex-1"></div>
          <button
            onClick={onClose}
            className="px-6 py-2 bg-gray-200 text-gray-700 rounded-xl font-medium hover:bg-gray-300 transition-colors"
          >
            取消
          </button>
          <button
            onClick={() => { onSave(localBudgets); onClose(); }}
            className="px-6 py-2 bg-indigo-600 text-white rounded-xl font-medium hover:bg-indigo-700 transition-colors shadow-lg flex items-center gap-2"
          >
            <Save size={18} /> 保存设置
          </button>
        </div>
      </GlassCard>
    </div>
  );
};