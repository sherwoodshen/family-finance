import React, { useState } from 'react';
import { Budget, CategoryItem, Member, Role, Transaction, TransactionType } from '../types';
import { GlassCard } from './GlassCard';
import { Save, Plus, Trash2, Search, X, FileText, CheckCircle, AlertTriangle, Download, Database, Copy, AlertCircle, Loader2 } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';

interface SettingsPanelProps {
  transactions: Transaction[];
  budgets: Budget[];
  categories: CategoryItem[];
  members: Member[];
  onSaveBudgets: (budgets: Budget[]) => Promise<void>; // Changed to Promise
  onSaveCategories: (categories: CategoryItem[]) => Promise<void>; // Changed to Promise
  onSaveMembers: (members: Member[]) => Promise<void>; // Changed to Promise
  onImportTransactions: (transactions: Omit<Transaction, 'id' | 'userId' | 'userName'>[]) => void;
  onClose: () => void;
}

type Tab = 'budgets' | 'categories' | 'members' | 'data' | 'db';

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ 
  transactions, budgets, categories, members, 
  onSaveBudgets, onSaveCategories, onSaveMembers, onImportTransactions,
  onClose 
}) => {
  const [activeTab, setActiveTab] = useState<Tab>('budgets');
  const [isSaving, setIsSaving] = useState(false);

  // 初始化本地状态，确保 subTags 始终为数组
  const [localBudgets, setLocalBudgets] = useState<Budget[]>(JSON.parse(JSON.stringify(budgets)));
  const [localCategories, setLocalCategories] = useState<CategoryItem[]>(
    JSON.parse(JSON.stringify(categories)).map((c: any) => ({
      ...c,
      subTags: Array.isArray(c.subTags) ? c.subTags : []
    }))
  );
  const [localMembers, setLocalMembers] = useState<Member[]>(JSON.parse(JSON.stringify(members)));

  const [selectedCategoryToAdd, setSelectedCategoryToAdd] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [activeCategoryType, setActiveCategoryType] = useState<'expense' | 'income'>('expense');

  const SQL_CODE = `-- 【修复标签无法保存】请在 Supabase SQL Editor 中运行：

-- 1. 为现有分类表添加标签支持 (核心修复)
ALTER TABLE categories ADD COLUMN IF NOT EXISTS "subTags" TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE categories ADD COLUMN IF NOT EXISTS "isDefault" BOOLEAN DEFAULT false;

-- 2. 为账单表添加标签和成员支持
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT '{}'::TEXT[];
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS "userId" TEXT;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS "userName" TEXT;

-- 3. 开启公共访问权限 (防止 403 错误)
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public Access Categories" ON categories;
CREATE POLICY "Public Access Categories" ON categories FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public Access Transactions" ON transactions;
CREATE POLICY "Public Access Transactions" ON transactions FOR ALL USING (true) WITH CHECK (true);`;

  const handleBudgetChange = (index: number, field: 'category' | 'limit' | 'description', val: string) => {
    setLocalBudgets(prev => {
        const newArr = [...prev];
        const updated = { ...newArr[index] };
        if (field === 'limit') updated.limit = parseInt(val) || 0;
        if (field === 'description') updated.description = val;
        if (field === 'category') updated.category = val;
        newArr[index] = updated;
        return newArr;
    });
  };

  const addBudgetForCategory = () => {
    if (!selectedCategoryToAdd) return;
    if (localBudgets.some(b => b.category === selectedCategoryToAdd)) return;
    const newBudget: Budget = { category: selectedCategoryToAdd, limit: 0, description: '' };
    setLocalBudgets([...localBudgets, newBudget]);
    setSelectedCategoryToAdd('');
  };

  const deleteBudget = (index: number) => {
    const b = localBudgets[index];
    if (confirm(`确定要移除 "${b.category}" 的年度预算设置吗？`)) {
      setLocalBudgets(localBudgets.filter((_, i) => i !== index));
    }
  };

  const addCategory = () => {
    if (!newCatName.trim()) return;
    if (localCategories.some(c => c.name === newCatName && c.type === activeCategoryType)) {
      alert('该分类已存在');
      return;
    }
    setLocalCategories([...localCategories, { id: uuidv4(), name: newCatName.trim(), type: activeCategoryType, isDefault: false, subTags: [] }]);
    setNewCatName('');
  };

  const deleteCategory = (id: string) => {
    if (confirm('确定删除此分类吗？')) {
      setLocalCategories(localCategories.filter(c => c.id !== id));
    }
  };

  const addSubTag = (categoryId: string, tag: string) => {
    const cleanTag = tag.trim();
    if (!cleanTag) return;
    setLocalCategories(prev => prev.map(c => {
      if (c.id === categoryId) {
        const currentTags = Array.isArray(c.subTags) ? c.subTags : [];
        if (currentTags.includes(cleanTag)) return c;
        const updated = { ...c, subTags: [...currentTags, cleanTag] };
        console.log('Adding tag to category:', updated); // Debug log
        return updated;
      }
      return c;
    }));
  };

  const removeSubTag = (categoryId: string, tag: string) => {
    setLocalCategories(prev => prev.map(c => {
      if (c.id === categoryId) {
        return { ...c, subTags: (c.subTags || []).filter(t => t !== tag) };
      }
      return c;
    }));
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      console.log('Saving all settings to cloud...', localCategories);
      // 同时发起三个保存请求并等待它们全部完成
      await Promise.all([
        onSaveBudgets(localBudgets),
        onSaveCategories(localCategories),
        onSaveMembers(localMembers)
      ]);
      console.log('All settings saved successfully');
      onClose(); // 只有保存成功后才关闭
    } catch (error) {
      console.error('Failed to save settings:', error);
      alert('保存失败，请检查网络连接或数据库权限。');
    } finally {
      setIsSaving(false);
    }
  };

  const copySQL = () => {
    navigator.clipboard.writeText(SQL_CODE);
    alert("SQL 代码已复制到剪贴板");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <GlassCard className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white/95" title="账本设置">
        
        <div className="flex gap-2 mb-4 border-b border-gray-200 pb-1 overflow-x-auto">
          {['budgets', 'categories', 'members', 'data', 'db'].map((tab) => (
            <button 
              key={tab}
              onClick={() => setActiveTab(tab as Tab)} 
              className={`px-4 py-2 rounded-t-lg font-medium transition-colors whitespace-nowrap ${
                activeTab === tab 
                  ? tab === 'db' ? 'bg-orange-100 text-orange-700 border-b-2 border-orange-600' : 'bg-indigo-100 text-indigo-700 border-b-2 border-indigo-600'
                  : 'text-gray-500 hover:bg-gray-100'
              }`}
            >
              {tab === 'budgets' ? '年度预算' : tab === 'categories' ? '分类管理' : tab === 'members' ? '成员协作' : tab === 'data' ? '数据管理' : '数据库配置'}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto pr-2 min-h-[300px] max-h-[60vh] custom-scrollbar">
          
          {activeTab === 'budgets' && (
            <div className="space-y-3">
              <p className="text-sm text-gray-500 mb-2">管理年度预算项目。</p>
              <div className="flex gap-2 p-3 bg-indigo-50/50 rounded-xl border border-indigo-100 items-center mb-4">
                 <select
                    value={selectedCategoryToAdd}
                    onChange={(e) => setSelectedCategoryToAdd(e.target.value)}
                    className="flex-1 px-3 py-1.5 bg-white border border-gray-200 rounded-lg outline-none text-sm"
                 >
                    <option value="">选择已有分类添加预算...</option>
                    {localCategories
                        .filter(c => c.type === 'expense' && !localBudgets.some(b => b.category === c.name))
                        .map(c => (
                            <option key={c.id} value={c.name}>{c.name}</option>
                        ))
                    }
                 </select>
                 <button onClick={addBudgetForCategory} disabled={!selectedCategoryToAdd} className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shadow-sm"><Plus size={16}/></button>
              </div>
              {localBudgets.map((budget, index) => (
                  <div key={index} className="p-3 bg-white border border-gray-100 rounded-xl flex flex-col gap-2 group">
                    <div className="flex items-center justify-between gap-3">
                        <input type="text" value={budget.category} onChange={(e) => handleBudgetChange(index, 'category', e.target.value)} className="flex-1 font-medium text-gray-700 bg-transparent border-b border-transparent focus:border-indigo-300 outline-none"/>
                        <div className="flex items-center gap-2">
                            <span className="text-gray-400 text-sm">¥</span>
                            <input type="number" value={budget.limit} onChange={(e) => handleBudgetChange(index, 'limit', e.target.value)} className="w-24 px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-right font-mono text-sm"/>
                            <button onClick={() => deleteBudget(index)} className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg"><Trash2 size={16} /></button>
                        </div>
                    </div>
                    <input type="text" placeholder="描述..." value={budget.description || ''} onChange={(e) => handleBudgetChange(index, 'description', e.target.value)} className="w-full px-2 py-1 text-xs text-gray-500 bg-gray-50/50 rounded outline-none"/>
                  </div>
              ))}
            </div>
          )}

          {activeTab === 'categories' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3 p-1">
                <div className="flex bg-gray-100 p-1 rounded-lg">
                   <button onClick={() => setActiveCategoryType('expense')} className={`px-4 py-1.5 rounded-md text-sm font-medium ${activeCategoryType === 'expense' ? 'bg-white text-red-500' : 'text-gray-500'}`}>支出</button>
                   <button onClick={() => setActiveCategoryType('income')} className={`px-4 py-1.5 rounded-md text-sm font-medium ${activeCategoryType === 'income' ? 'bg-white text-green-500' : 'text-gray-500'}`}>收入</button>
                </div>
                <div className="relative flex-1">
                   <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                   <input type="text" placeholder="新分类" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCategory()} className="w-full pl-9 pr-12 py-2 bg-white border border-gray-200 rounded-lg text-sm"/>
                   <button onClick={addCategory} className="absolute right-1 top-1 bottom-1 px-3 bg-indigo-600 text-white rounded-md"><Plus size={16} /></button>
                </div>
              </div>
              <div className="space-y-2">
                {localCategories.filter(c => c.type === activeCategoryType).map(cat => (
                  <div key={cat.id} className="p-3 hover:bg-gray-50 rounded-lg group border border-transparent hover:border-gray-100 transition-all">
                     <div className="flex justify-between items-center">
                        <span className="text-gray-700 font-medium">{cat.name}</span>
                        {!cat.isDefault && <button onClick={() => deleteCategory(cat.id)} className="text-gray-400 hover:text-red-500 opacity-0 group-hover:opacity-100"><Trash2 size={16} /></button>}
                     </div>
                     <div className="flex flex-wrap items-center gap-2 mt-2">
                        {(Array.isArray(cat.subTags) ? cat.subTags : []).map(tag => (
                            <span key={tag} className="text-[10px] bg-white border border-gray-200 text-gray-500 px-2 py-0.5 rounded-full flex items-center gap-1 hover:text-red-500">
                                #{tag}
                                <X size={10} className="cursor-pointer" onClick={() => removeSubTag(cat.id, tag)}/>
                            </span>
                        ))}
                        <input 
                            type="text" 
                            placeholder="+输入标签并回车" 
                            className="px-2 py-0.5 text-[10px] bg-gray-100 rounded-full w-32 outline-none focus:w-40 transition-all" 
                            onKeyDown={(e) => { 
                                if (e.key === 'Enter') { 
                                    addSubTag(cat.id, e.currentTarget.value); 
                                    e.currentTarget.value = ''; 
                                } 
                            }}
                        />
                     </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'db' && (
            <div className="space-y-4">
              <div className="bg-orange-50 p-4 rounded-xl border border-orange-200 text-orange-800">
                 <div className="flex items-center gap-2 font-bold mb-2 text-lg">
                    <Database size={20} />
                    <span>Supabase 数据库同步修复</span>
                 </div>
                 <p className="text-sm mb-4">如果您发现“分类标签”无法保存，通常是因为 Supabase 中的表已经存在，但缺少了对应的列。请在 SQL Editor 中运行以下代码：</p>
                 
                 <div className="bg-white/80 rounded-lg p-3 border border-orange-200 relative group">
                    <pre className="text-[11px] font-mono text-gray-700 overflow-x-auto whitespace-pre-wrap leading-tight">
                       {SQL_CODE}
                    </pre>
                    <button 
                        onClick={copySQL}
                        className="absolute top-2 right-2 p-2 bg-orange-600 text-white rounded-lg shadow hover:bg-orange-700 transition-colors"
                        title="复制 SQL"
                    >
                        <Copy size={14} />
                    </button>
                 </div>
                 <div className="mt-4 flex items-start gap-2 text-xs opacity-80">
                    <AlertCircle size={14} className="mt-0.5" />
                    <p>运行 SQL 后，在此处点击右下角的“保存更改”，您的本地标签数据就会同步到云端。</p>
                 </div>
              </div>
            </div>
          )}

          {activeTab === 'members' && (
             <div className="p-8 text-center text-gray-400">
                <p>成员协作管理已在首页身份切换中实现。</p>
             </div>
          )}

          {activeTab === 'data' && (
            <div className="space-y-4">
               <button onClick={() => alert('已集成导出功能到首页导航')} className="w-full p-4 bg-gray-50 border border-dashed rounded-xl text-gray-500">
                  前往数据统计区域导出 CSV
               </button>
            </div>
          )}

        </div>

        <div className="pt-4 mt-2 border-t border-gray-200 flex justify-end gap-3 shrink-0">
           <button onClick={onClose} disabled={isSaving} className="px-5 py-2.5 text-gray-600 font-medium hover:bg-gray-100 rounded-xl disabled:opacity-50">取消</button>
           <button 
                onClick={handleSaveAll} 
                disabled={isSaving}
                className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl font-medium hover:bg-indigo-700 shadow-lg flex items-center gap-2 disabled:bg-indigo-400 transition-all min-w-[120px] justify-center"
            >
               {isSaving ? (
                 <>
                   <Loader2 size={18} className="animate-spin" />
                   保存中...
                 </>
               ) : (
                 <>
                   <Save size={18} /> 
                   保存更改
                 </>
               )}
           </button>
        </div>

      </GlassCard>
    </div>
  );
};