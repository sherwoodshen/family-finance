import React, { useState, useRef } from 'react';
import { Budget, CategoryItem, Member, Role, Transaction, TransactionType } from '../types';
import { GlassCard } from './GlassCard';
import { Save, Plus, Trash2, Search, X, FileText, CheckCircle, AlertTriangle, Download, Database, Copy, AlertCircle, Loader2, Upload, FileSpreadsheet, ListPlus } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import * as XLSX from 'xlsx';

interface SettingsPanelProps {
  transactions: Transaction[];
  budgets: Budget[];
  categories: CategoryItem[];
  members: Member[];
  onSaveBudgets: (budgets: Budget[]) => Promise<void>;
  onSaveCategories: (categories: CategoryItem[]) => Promise<void>;
  onSaveMembers: (members: Member[]) => Promise<void>;
  onImportTransactions: (transactions: Omit<Transaction, 'id' | 'userId' | 'userName'>[]) => void;
  onClose: () => void;
}

type Tab = 'budgets' | 'categories' | 'members' | 'data';

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ 
  transactions, budgets, categories, members, 
  onSaveBudgets, onSaveCategories, onSaveMembers, onImportTransactions,
  onClose 
}) => {
  const [activeTab, setActiveTab] = useState<Tab>('budgets');
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [localBudgets, setLocalBudgets] = useState<Budget[]>(JSON.parse(JSON.stringify(budgets)));
  const [localCategories, setLocalCategories] = useState<CategoryItem[]>(
    JSON.parse(JSON.stringify(categories)).map((c: any) => ({
      ...c,
      subTags: Array.isArray(c.subTags) ? c.subTags : []
    }))
  );
  const [localMembers, setLocalMembers] = useState<Member[]>(JSON.parse(JSON.stringify(members)));

  const [importData, setImportData] = useState<any[]>([]);
  const [selectedCategoryToAdd, setSelectedCategoryToAdd] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [activeCategoryType, setActiveCategoryType] = useState<'expense' | 'income'>('expense');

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
        return { ...c, subTags: [...currentTags, cleanTag] };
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

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws);
        if (data.length === 0) { alert("文件内容为空"); return; }
        setImportData(data);
      } catch (err) { alert("读取文件失败"); }
    };
    reader.readAsBinaryString(file);
  };

  const confirmImport = () => {
    if (importData.length === 0) return;
    const processed = importData.map(item => ({
      date: item.日期 || item.Date || new Date().toISOString().split('T')[0],
      amount: parseFloat(item.金额 || item.Amount || 0),
      type: (item.类型 || item.Type) === '收入' ? 'income' : 'expense' as TransactionType,
      category: item.分类 || item.Category || '其他',
      description: item.备注 || item.Description || item.分类 || '批量导入',
      tags: item.标签 ? item.标签.split(/[，,]/) : []
    }));
    onImportTransactions(processed);
    setImportData([]);
    alert(`成功导入 ${processed.length} 条记录`);
  };

  const exportTransactions = () => {
    const ws = XLSX.utils.json_to_sheet(transactions.map(t => ({
      日期: t.date, 类型: t.type === 'income' ? '收入' : '支出', 金额: t.amount,
      分类: t.category, 备注: t.description, 标签: (t.tags || []).join(','), 记录人: t.userName
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "收支明细");
    XLSX.writeFile(wb, `M.S家庭账本_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      // 串行保存以定位具体哪个表报错，或者用 Promise.allSettled
      await onSaveBudgets(localBudgets);
      await onSaveCategories(localCategories);
      await onSaveMembers(localMembers);
      onClose();
    } catch (error: any) {
      console.error('Save Settings Error Object:', error);
      const msg = error.message || '未知数据库错误';
      alert(`保存失败: ${msg}\n\n建议: 请确保已在 Supabase 运行最新的 SQL 修复脚本，并检查网络。`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <GlassCard className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white/95 shadow-2xl" title="账本设置">
        <div className="flex gap-2 mb-4 border-b border-gray-200 pb-1 overflow-x-auto">
          {(['budgets', 'categories', 'members', 'data'] as Tab[]).map((tab) => (
            <button 
              key={tab}
              onClick={() => setActiveTab(tab)} 
              className={`px-4 py-2 rounded-t-lg font-medium transition-colors whitespace-nowrap ${
                activeTab === tab ? 'bg-indigo-100 text-indigo-700 border-b-2 border-indigo-600' : 'text-gray-500 hover:bg-gray-100'
              }`}
            >
              {tab === 'budgets' ? '年度预算' : tab === 'categories' ? '分类管理' : tab === 'members' ? '成员协作' : '数据管理'}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto pr-2 min-h-[300px] max-h-[60vh] custom-scrollbar">
          {activeTab === 'budgets' && (
            <div className="space-y-3">
              <p className="text-sm text-gray-500 mb-2">管理年度预算项目。</p>
              <div className="flex gap-2 p-3 bg-indigo-50/50 rounded-xl border border-indigo-100 items-center mb-4">
                 <select value={selectedCategoryToAdd} onChange={(e) => setSelectedCategoryToAdd(e.target.value)} className="flex-1 px-3 py-1.5 bg-white border border-gray-200 rounded-lg outline-none text-sm">
                    <option value="">选择已有分类添加预算...</option>
                    {localCategories.filter(c => c.type === 'expense' && !localBudgets.some(b => b.category === c.name)).map(c => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                 </select>
                 <button onClick={addBudgetForCategory} disabled={!selectedCategoryToAdd} className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shadow-sm transition-all active:scale-95"><Plus size={16}/></button>
              </div>
              {localBudgets.map((budget, index) => (
                  <div key={index} className="p-3 bg-white border border-gray-100 rounded-xl flex flex-col gap-2 group hover:shadow-sm transition-all">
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
                   <button onClick={() => setActiveCategoryType('expense')} className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${activeCategoryType === 'expense' ? 'bg-white text-red-500 shadow-sm' : 'text-gray-500'}`}>支出</button>
                   <button onClick={() => setActiveCategoryType('income')} className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${activeCategoryType === 'income' ? 'bg-white text-green-500 shadow-sm' : 'text-gray-500'}`}>收入</button>
                </div>
                <div className="relative flex-1">
                   <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                   <input type="text" placeholder="新分类" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCategory()} className="w-full pl-9 pr-12 py-2 bg-white border border-gray-200 rounded-lg text-sm"/>
                   <button onClick={addCategory} className="absolute right-1 top-1 bottom-1 px-3 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-all active:scale-95"><Plus size={16} /></button>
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
                            <span key={tag} className="text-[10px] bg-white border border-gray-200 text-gray-500 px-2 py-0.5 rounded-full flex items-center gap-1 hover:text-red-500 transition-all">
                                #{tag} <X size={10} className="cursor-pointer" onClick={() => removeSubTag(cat.id, tag)}/>
                            </span>
                        ))}
                        <input type="text" placeholder="+输入标签并回车" className="px-2 py-0.5 text-[10px] bg-gray-100 rounded-full w-32 outline-none focus:w-40 transition-all" onKeyDown={(e) => { if (e.key === 'Enter') { addSubTag(cat.id, e.currentTarget.value); e.currentTarget.value = ''; } }}/>
                     </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'members' && (
             <div className="p-12 text-center text-gray-400 flex flex-col items-center gap-4">
                <div className="p-4 bg-gray-50 rounded-full text-gray-300"><Database size={48} /></div>
                <div className="max-w-xs">
                    <p className="text-gray-600 font-medium mb-1">成员协作管理</p>
                    <p className="text-sm">成员协作已在首页身份切换中实现。如需管理云端同步权限，请在 Supabase 后台进行成员邀请。</p>
                </div>
             </div>
          )}

          {activeTab === 'data' && (
            <div className="space-y-6">
               <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div onClick={exportTransactions} className="p-6 bg-white border border-gray-200 rounded-2xl flex flex-col items-center gap-3 cursor-pointer hover:border-indigo-300 hover:shadow-lg hover:shadow-indigo-500/10 transition-all group">
                    <div className="p-3 bg-indigo-50 rounded-xl text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-all"><Download size={24} /></div>
                    <span className="font-medium text-gray-700">导出数据 (Excel)</span>
                  </div>
                  <div onClick={() => fileInputRef.current?.click()} className="p-6 bg-white border border-gray-200 rounded-2xl flex flex-col items-center gap-3 cursor-pointer hover:border-green-300 hover:shadow-lg hover:shadow-green-500/10 transition-all group">
                    <div className="p-3 bg-green-50 rounded-xl text-green-600 group-hover:bg-green-600 group-hover:text-white transition-all"><Upload size={24} /></div>
                    <span className="font-medium text-gray-700">导入数据 (CSV/Excel)</span>
                    <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept=".csv, .xlsx, .xls" />
                  </div>
               </div>
               {importData.length > 0 && (
                  <div className="mt-4 border border-green-100 rounded-2xl overflow-hidden shadow-xl bg-white animate-in slide-in-from-bottom-4 duration-300">
                    <div className="bg-green-50 px-4 py-3 flex justify-between items-center border-b border-green-100">
                        <span className="font-bold text-green-700">待导入预览 ({importData.length} 条)</span>
                        <div className="flex gap-2">
                             <button onClick={() => setImportData([])} className="text-xs text-gray-500 hover:text-red-500 px-2 py-1">取消</button>
                             <button onClick={confirmImport} className="bg-green-600 text-white text-xs px-4 py-1.5 rounded-lg font-bold hover:bg-green-700 flex items-center gap-1"><ListPlus size={14} /> 确认导入</button>
                        </div>
                    </div>
                  </div>
               )}
            </div>
          )}
        </div>

        <div className="pt-4 mt-2 border-t border-gray-200 flex justify-end gap-3 shrink-0">
           <button onClick={onClose} disabled={isSaving} className="px-5 py-2.5 text-gray-600 font-medium hover:bg-gray-100 rounded-xl disabled:opacity-50 transition-all">取消</button>
           <button onClick={handleSaveAll} disabled={isSaving} className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl font-medium hover:bg-indigo-700 shadow-lg flex items-center gap-2 disabled:bg-indigo-400 transition-all min-w-[120px] justify-center active:scale-95">
               {isSaving ? <><Loader2 size={18} className="animate-spin" /> 保存中...</> : <><Save size={18} /> 保存更改</>}
           </button>
        </div>
      </GlassCard>
    </div>
  );
};
