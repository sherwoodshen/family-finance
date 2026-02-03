import React, { useState } from 'react';
import { Budget, CategoryItem, Member, Role, Transaction, TransactionType } from '../types';
import { GlassCard } from './GlassCard';
import { Save, Plus, Trash2, Search, X, FileText, CheckCircle, AlertTriangle, Download } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';

interface SettingsPanelProps {
  transactions: Transaction[];
  budgets: Budget[];
  categories: CategoryItem[];
  members: Member[];
  onSaveBudgets: (budgets: Budget[]) => void;
  onSaveCategories: (categories: CategoryItem[]) => void;
  onSaveMembers: (members: Member[]) => void;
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

  // Local state for edits
  const [localBudgets, setLocalBudgets] = useState<Budget[]>(JSON.parse(JSON.stringify(budgets)));
  const [localCategories, setLocalCategories] = useState<CategoryItem[]>(JSON.parse(JSON.stringify(categories)));
  const [localMembers, setLocalMembers] = useState<Member[]>(JSON.parse(JSON.stringify(members)));

  // Budget Inputs
  const [selectedCategoryToAdd, setSelectedCategoryToAdd] = useState('');

  // Category Inputs
  const [newCatName, setNewCatName] = useState('');
  const [activeCategoryType, setActiveCategoryType] = useState<'expense' | 'income'>('expense');

  // Import State
  const [importText, setImportText] = useState('');
  const [parsedImportData, setParsedImportData] = useState<Omit<Transaction, 'id' | 'userId' | 'userName'>[]>([]);
  const [importError, setImportError] = useState('');
  const [activeStep, setActiveStep] = useState<'input' | 'preview'>('input');

  // --- Handlers ---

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
    
    // Check if budget already exists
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
        const currentTags = c.subTags || [];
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

  const removeMember = (id: string) => {
    if (localMembers.length <= 1) {
      alert('至少保留一名成员');
      return;
    }
    if (confirm('确定移除该成员吗？')) {
      setLocalMembers(localMembers.filter(m => m.id !== id));
    }
  };
  
  const updateMemberRole = (id: string, role: Role) => {
     setLocalMembers(localMembers.map(m => m.id === id ? { ...m, role } : m));
  };

  const handleSaveAll = () => {
    onSaveBudgets(localBudgets);
    onSaveCategories(localCategories);
    onSaveMembers(localMembers);
    onClose();
  };

  // --- Export Logic ---
  const handleExport = () => {
    const header = "日期,分类,金额,类型,备注,标签\n";
    const sorted = [...transactions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const rows = sorted.map(t => {
       const typeStr = t.type === 'income' ? '收入' : '支出';
       const safeCategory = t.category.replace(/,/g, '，');
       const safeDesc = (t.description || '').replace(/,/g, '，');
       const safeTags = (t.tags || []).join(' '); 
       return `${t.date},${safeCategory},${t.amount},${typeStr},${safeDesc},${safeTags}`;
    }).join('\n');

    const csvContent = header + rows;
    const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `MS家庭记账数据_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // --- Import Logic ---
  const parseImportText = () => {
    setImportError('');
    if (!importText.trim()) {
      setImportError('请先粘贴数据');
      return;
    }

    const lines = importText.trim().split('\n');
    const parsed: Omit<Transaction, 'id' | 'userId' | 'userName'>[] = [];
    let errors = 0;

    lines.forEach((line, index) => {
      const parts = line.replace(/，/g, ',').split(/,|\t/);
      const cleanParts = parts.map(p => p.trim());
      if (cleanParts.length < 3) {
        if (cleanParts.length === 1 && cleanParts[0] === '') return;
        return; 
      }

      const dateStr = cleanParts[0];
      const categoryStr = cleanParts[1];
      const amountStr = cleanParts[2];
      const typeStr = cleanParts[3] || '支出';
      const descStr = cleanParts[4] || categoryStr; 
      const tagStr = cleanParts[5] || '';

      const amount = parseFloat(amountStr);
      if (isNaN(amount)) {
        errors++;
        return;
      }

      let type: TransactionType = 'expense';
      if (['收入', 'income', '+', 'in'].some(k => typeStr.toLowerCase().includes(k))) {
        type = 'income';
      }

      parsed.push({
        date: dateStr,
        category: categoryStr,
        amount: Math.abs(amount), 
        type: type,
        description: descStr,
        tags: tagStr ? tagStr.split(' ').filter(t => t) : []
      });
    });

    if (parsed.length === 0) {
      setImportError('未能识别有效数据，请检查格式');
    } else {
      setParsedImportData(parsed);
      setActiveStep('preview');
    }
  };

  const confirmImport = () => {
    onImportTransactions(parsedImportData);
    setImportText('');
    setParsedImportData([]);
    setActiveStep('input');
    alert(`成功导入 ${parsedImportData.length} 条记录`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <GlassCard className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white/95" title="账本设置">
        
        {/* Tabs */}
        <div className="flex gap-2 mb-4 border-b border-gray-200 pb-1 overflow-x-auto">
          <button onClick={() => setActiveTab('budgets')} className={`px-4 py-2 rounded-t-lg font-medium transition-colors whitespace-nowrap ${activeTab === 'budgets' ? 'bg-indigo-100 text-indigo-700 border-b-2 border-indigo-600' : 'text-gray-500 hover:bg-gray-100'}`}>
            年度预算
          </button>
          <button onClick={() => setActiveTab('categories')} className={`px-4 py-2 rounded-t-lg font-medium transition-colors whitespace-nowrap ${activeTab === 'categories' ? 'bg-indigo-100 text-indigo-700 border-b-2 border-indigo-600' : 'text-gray-500 hover:bg-gray-100'}`}>
            分类管理
          </button>
          <button onClick={() => setActiveTab('members')} className={`px-4 py-2 rounded-t-lg font-medium transition-colors whitespace-nowrap ${activeTab === 'members' ? 'bg-indigo-100 text-indigo-700 border-b-2 border-indigo-600' : 'text-gray-500 hover:bg-gray-100'}`}>
            成员协作
          </button>
          <button onClick={() => setActiveTab('data')} className={`px-4 py-2 rounded-t-lg font-medium transition-colors whitespace-nowrap ${activeTab === 'data' ? 'bg-indigo-100 text-indigo-700 border-b-2 border-indigo-600' : 'text-gray-500 hover:bg-gray-100'}`}>
            数据管理
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto pr-2 min-h-[300px] max-h-[60vh] custom-scrollbar">
          
          {/* BUDGETS TAB */}
          {activeTab === 'budgets' && (
            <div className="space-y-3">
              <p className="text-sm text-gray-500 mb-2">管理年度预算项目。未设置预算的分类不会显示在首页预算卡片中。</p>
              
              {/* Add New Budget Item */}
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
                 <button 
                    onClick={addBudgetForCategory}
                    disabled={!selectedCategoryToAdd}
                    className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                    title="添加预算"
                 >
                    <Plus size={16} />
                 </button>
              </div>

              {localBudgets.map((budget, index) => (
                  <div key={index} className="p-3 bg-white border border-gray-100 rounded-xl flex flex-col gap-2 group hover:shadow-sm transition-shadow">
                    <div className="flex items-center justify-between gap-3">
                        {/* Editable Name Input */}
                        <div className="flex-1 min-w-0">
                           <input
                              type="text"
                              value={budget.category}
                              onChange={(e) => handleBudgetChange(index, 'category', e.target.value)}
                              className="w-full font-medium text-gray-700 bg-transparent border-b border-transparent hover:border-gray-200 focus:border-indigo-300 outline-none transition-colors"
                              placeholder="分类名称"
                           />
                        </div>
                        
                        <div className="flex items-center gap-2 shrink-0">
                            <span className="text-gray-400 text-sm">¥</span>
                            <input
                                type="number"
                                placeholder="0"
                                value={budget.limit}
                                onChange={(e) => handleBudgetChange(index, 'limit', e.target.value)}
                                className="w-24 sm:w-28 px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-indigo-300 outline-none text-right font-mono text-sm"
                            />
                            <button 
                                onClick={() => deleteBudget(index)} 
                                className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                                title="删除此预算项目"
                            >
                                <Trash2 size={16} />
                            </button>
                        </div>
                    </div>
                    <input
                        type="text"
                        placeholder="添加预算执行说明..."
                        value={budget.description || ''}
                        onChange={(e) => handleBudgetChange(index, 'description', e.target.value)}
                        className="w-full px-2 py-1 text-xs text-gray-500 bg-gray-50/50 border-b border-transparent hover:border-gray-200 focus:border-indigo-300 outline-none transition-colors rounded"
                    />
                  </div>
              ))}
              
              {localBudgets.length === 0 && (
                  <div className="text-center py-8 text-gray-400 border-2 border-dashed border-gray-100 rounded-xl">
                      <p>暂无预算项目</p>
                      <p className="text-xs mt-1">请从上方下拉框选择分类添加</p>
                  </div>
              )}
            </div>
          )}

          {/* CATEGORIES TAB */}
          {activeTab === 'categories' && (
            <div className="space-y-4">
              {/* Filter and Add Section */}
              <div className="flex flex-col sm:flex-row gap-3 p-1">
                {/* Type Toggle Buttons */}
                <div className="flex bg-gray-100 p-1 rounded-lg shrink-0 self-start sm:self-center">
                   <button
                      onClick={() => setActiveCategoryType('expense')}
                      className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${activeCategoryType === 'expense' ? 'bg-white text-red-500 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                   >
                      支出
                   </button>
                   <button
                      onClick={() => setActiveCategoryType('income')}
                      className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${activeCategoryType === 'income' ? 'bg-white text-green-500 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                   >
                      收入
                   </button>
                </div>

                {/* Search/Input Field */}
                <div className="relative flex-1">
                   <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                   <input 
                      type="text" 
                      placeholder="新分类名称" 
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addCategory()}
                      className="w-full pl-9 pr-12 py-2 bg-white border border-gray-200 rounded-lg outline-none text-sm focus:ring-2 focus:ring-indigo-300 transition-shadow"
                   />
                   <button 
                      onClick={addCategory} 
                      className="absolute right-1 top-1 bottom-1 px-3 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 flex items-center justify-center transition-colors shadow-sm"
                   >
                      <Plus size={16} />
                   </button>
                </div>
              </div>

              {/* List */}
              <div className="space-y-2">
                {localCategories
                  .filter(c => c.type === activeCategoryType)
                  .map(cat => (
                  <div key={cat.id} className="flex flex-col p-3 hover:bg-gray-50 rounded-lg group border border-transparent hover:border-gray-100 transition-all">
                     {/* Category Row: Icon, Name, Actions */}
                     <div className="flex justify-between items-center">
                        <div className="flex items-center gap-3">
                            <span className={`w-2 h-2 rounded-full ${cat.type === 'expense' ? 'bg-red-400' : 'bg-green-400'}`}></span>
                            <span className="text-gray-700 font-medium">{cat.name}</span>
                            {cat.isDefault && <span className="text-[10px] bg-gray-100 text-gray-400 px-1.5 py-0.5 rounded">默认</span>}
                        </div>
                        {!cat.isDefault && (
                          <button 
                              onClick={() => deleteCategory(cat.id)} 
                              className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg opacity-0 group-hover:opacity-100 transition-all"
                              title="删除分类"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                     </div>
                     
                     {/* Sub-tags Row */}
                     <div className="flex flex-wrap items-center gap-2 pl-5 mt-2">
                        {(cat.subTags || []).map(tag => (
                            <span key={tag} className="group/tag relative text-[11px] bg-white border border-gray-200 text-gray-500 px-2 py-0.5 rounded-full flex items-center gap-1 hover:border-indigo-300 hover:text-indigo-600 transition-colors cursor-default select-none">
                                #{tag}
                                <button
                                    onClick={() => removeSubTag(cat.id, tag)}
                                    className="hidden group-hover/tag:flex items-center justify-center ml-1 text-gray-400 hover:text-red-500"
                                >
                                    <X size={10} />
                                </button>
                            </span>
                        ))}
                        
                        <div className="relative group/add flex items-center">
                            <Plus size={12} className="absolute left-1.5 text-gray-400 pointer-events-none" />
                            <input 
                                type="text"
                                placeholder="添加标签"
                                className="pl-5 pr-2 py-0.5 text-[11px] bg-gray-100/50 border border-transparent hover:bg-white hover:border-gray-200 focus:bg-white focus:border-indigo-300 rounded-full w-20 focus:w-28 transition-all outline-none text-gray-600 placeholder-gray-400"
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        addSubTag(cat.id, e.currentTarget.value);
                                        e.currentTarget.value = '';
                                    }
                                }}
                            />
                        </div>
                     </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* MEMBERS TAB */}
          {activeTab === 'members' && (
            <div className="space-y-4">
              <div className="space-y-2 mt-2">
                {localMembers.map(m => (
                  <div key={m.id} className="flex justify-between items-center p-3 bg-white border border-gray-100 rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-400 to-purple-400 flex items-center justify-center text-white font-bold text-sm">
                        {m.name[0]}
                      </div>
                      <div>
                        <p className="font-medium text-gray-800">{m.name}</p>
                        <p className="text-xs text-gray-500">
                          {m.role === 'admin' ? '管理员' : '记账员'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                       <select 
                          value={m.role}
                          onChange={(e) => updateMemberRole(m.id, e.target.value as Role)}
                          className="text-xs bg-gray-50 border border-gray-200 rounded px-2 py-1 outline-none"
                       >
                          <option value="admin">管理员</option>
                          <option value="editor">记账员</option>
                       </select>
                       <button onClick={() => removeMember(m.id)} className="text-gray-400 hover:text-red-500" title="删除成员">
                         <Trash2 size={16} />
                       </button>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-400 text-center mt-4">暂不支持添加新成员，仅支持管理现有成员。</p>
            </div>
          )}

          {/* DATA IMPORT/EXPORT TAB */}
          {activeTab === 'data' && (
            <div className="space-y-4">
               {/* Export Section */}
               <div className="bg-green-50 p-3 rounded-lg text-sm text-green-800 flex justify-between items-center border border-green-100">
                  <div className="flex gap-2 items-center">
                    <FileText size={16} />
                    <span>已有 <b>{transactions.length}</b> 条收支记录</span>
                  </div>
                  <button 
                    onClick={handleExport}
                    className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700 transition-colors flex items-center gap-1 shadow-sm"
                  >
                    <Download size={14} /> 导出 Excel/CSV
                  </button>
               </div>
               
               <div className="h-px bg-gray-200 my-2"></div>

               {/* Import Section */}
               {activeStep === 'input' ? (
                 <div className="flex flex-col h-full gap-4">
                    <div className="bg-blue-50 p-3 rounded-lg text-sm text-blue-700 flex gap-2 items-start border border-blue-100">
                        <FileText size={16} className="mt-0.5 shrink-0" />
                        <div>
                            <p className="font-bold mb-1">批量导入说明</p>
                            <p className="mb-1">请从 Excel 或 CSV 复制数据并粘贴到下方文本框。</p>
                            <p className="font-mono text-xs bg-blue-100/50 p-1 rounded">格式要求：日期, 分类, 金额, 类型, 备注, 标签</p>
                            <p className="text-xs mt-1 opacity-75">例如: 2024-01-15, 外食餐饮, 300, 支出, 周末聚餐, 朋友</p>
                        </div>
                    </div>
                    
                    <textarea 
                        className="flex-1 min-h-[200px] w-full p-4 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-300 outline-none font-mono text-sm"
                        placeholder={`2024-01-01, 工资, 20000, 收入, 一月薪水\n2024-01-02, 交通费, 50, 支出, 打车去公司, 加班\n...`}
                        value={importText}
                        onChange={(e) => setImportText(e.target.value)}
                    />
                    
                    {importError && (
                        <div className="text-red-500 text-sm flex items-center gap-2">
                            <AlertTriangle size={16} />
                            {importError}
                        </div>
                    )}
                 </div>
               ) : (
                 <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                        <h4 className="font-medium text-gray-700">预览导入数据 ({parsedImportData.length} 条)</h4>
                        <button 
                            onClick={() => setActiveStep('input')}
                            className="text-xs text-indigo-600 hover:underline"
                        >
                            返回修改
                        </button>
                    </div>
                    <div className="border border-gray-200 rounded-xl overflow-hidden max-h-[300px] overflow-y-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-gray-50 text-gray-500 font-medium">
                                <tr>
                                    <th className="px-3 py-2">日期</th>
                                    <th className="px-3 py-2">分类</th>
                                    <th className="px-3 py-2 text-right">金额</th>
                                    <th className="px-3 py-2">类型</th>
                                    <th className="px-3 py-2">备注</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {parsedImportData.map((t, i) => (
                                    <tr key={i} className="hover:bg-gray-50">
                                        <td className="px-3 py-2 font-mono text-gray-600">{t.date}</td>
                                        <td className="px-3 py-2">{t.category}</td>
                                        <td className="px-3 py-2 text-right font-medium">{t.amount}</td>
                                        <td className={`px-3 py-2 ${t.type === 'income' ? 'text-green-600' : 'text-red-600'}`}>
                                            {t.type === 'income' ? '收入' : '支出'}
                                        </td>
                                        <td className="px-3 py-2 text-gray-500 truncate max-w-[150px]">{t.description}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                 </div>
               )}
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="pt-4 mt-2 border-t border-gray-200 flex justify-end gap-3 shrink-0">
           <button
             onClick={onClose}
             className="px-5 py-2.5 text-gray-600 font-medium hover:bg-gray-100 rounded-xl transition-colors"
           >
             取消
           </button>
           
           {(activeTab === 'data' && activeStep === 'preview') ? (
             <button
               onClick={confirmImport}
               className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl font-medium hover:bg-indigo-700 transition-colors shadow-lg shadow-indigo-200 flex items-center gap-2"
             >
               <CheckCircle size={18} />
               确认导入
             </button>
           ) : (activeTab !== 'data') ? (
             <button
               onClick={handleSaveAll}
               className="px-6 py-2.5 bg-indigo-600 text-white rounded-xl font-medium hover:bg-indigo-700 transition-colors shadow-lg shadow-indigo-200 flex items-center gap-2"
             >
               <Save size={18} />
               保存更改
             </button>
           ) : null}
        </div>

      </GlassCard>
    </div>
  );
};