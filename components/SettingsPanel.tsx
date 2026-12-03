import React, { useEffect, useState, useRef } from 'react';
import { Budget, CategoryItem, Transaction, TransactionType } from '../types';
import { GlassCard } from './GlassCard';
import { Save, Plus, Trash2, Pencil, X, Download, Loader2, Upload, ListPlus, GripVertical } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import * as XLSX from 'xlsx';

interface SettingsPanelProps {
  transactions: Transaction[];
  budgets: Budget[];
  categories: CategoryItem[];
  onSaveBudgets: (budgets: Budget[], removed: string[]) => Promise<void>;
  onSaveCategories: (categories: CategoryItem[], removed: string[]) => Promise<void>;
  onImportTransactions: (transactions: Omit<Transaction, 'id' | 'userId' | 'userName'>[]) => void;
  onClose: () => void;
}

type Tab = 'budgets' | 'categories' | 'data';
const budgetOrderKey = 'family-finance-budget-order';

function orderedBudgets(budgets: Budget[]) {
  try {
    const names: string[] = JSON.parse(localStorage.getItem(budgetOrderKey) ?? '[]');
    if (!Array.isArray(names)) return budgets;
    const rank = new Map(names.map((name, index) => [name, index]));
    return [...budgets].sort((a, b) => (rank.get(a.category) ?? Infinity) - (rank.get(b.category) ?? Infinity));
  } catch {
    return budgets;
  }
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ 
  transactions, budgets, categories,
  onSaveBudgets, onSaveCategories, onImportTransactions,
  onClose 
}) => {
  const [activeTab, setActiveTab] = useState<Tab>('budgets');
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [localBudgets, setLocalBudgets] = useState(() => orderedBudgets(budgets));
  const budgetRows = useRef<HTMLDivElement>(null);
  const settingsScroll = useRef<HTMLFieldSetElement>(null);
  const drag = useRef<{ from: number; to: number; pointerId: number; y: number; frame: number } | null>(null);
  const [dropTarget, setDropTarget] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => () => { if (drag.current) cancelAnimationFrame(drag.current.frame); }, []);
  const [localCategories, setLocalCategories] = useState<CategoryItem[]>(
    JSON.parse(JSON.stringify(categories)).map((c: any) => ({
      ...c,
      subTags: Array.isArray(c.subTags) ? c.subTags : []
    }))
  );
  const initialBudgets = useRef(budgets);
  const initialCategories = useRef(categories);
  const [budgetCategoryFlow, setBudgetCategoryFlow] = useState(false);
  const [tagEdit, setTagEdit] = useState<{ categoryId: string; original: string; value: string } | null>(null);
  const [settingsError, setSettingsError] = useState('');

  const [importData, setImportData] = useState<any[]>([]);
  const [selectedCategoryToAdd, setSelectedCategoryToAdd] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [activeCategoryType, setActiveCategoryType] = useState<'expense' | 'income'>('expense');

  function moveBudget(from: number, to: number) {
    setLocalBudgets(previous => {
      if (from === to || !previous[from] || !previous[to]) return previous;
      const next = [...previous];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  function trackBudgetDrag() {
    const active = drag.current;
    if (!active || !settingsScroll.current || !budgetRows.current) return;
    const bounds = settingsScroll.current.getBoundingClientRect();
    if (active.y < bounds.top + 40) settingsScroll.current.scrollTop -= 10;
    if (active.y > bounds.bottom - 40) settingsScroll.current.scrollTop += 10;
    const rows = Array.from(budgetRows.current.children as HTMLCollection);
    const target = rows.findIndex(row => {
      const rect = row.getBoundingClientRect();
      return active.y < rect.top + rect.height / 2;
    });
    const slot = target < 0 ? rows.length : target;
    const to = slot > active.from ? slot - 1 : slot;
    if (to !== active.to) {
      active.to = to;
      setDropTarget({ from: active.from, to });
    }
    active.frame = requestAnimationFrame(trackBudgetDrag);
  }

  function finishBudgetDrag(event: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    cancelAnimationFrame(active.frame);
    drag.current = null;
    setDropTarget(null);
    if (!cancelled) moveBudget(active.from, active.to);
  }

  const handleBudgetChange = (index: number, field: 'limit' | 'description', val: string) => {
    setLocalBudgets(prev => {
        const newArr = [...prev];
        const updated = { ...newArr[index] };
        if (field === 'limit') updated.limit = Number(val);
        if (field === 'description') updated.description = val;
        newArr[index] = updated;
        return newArr;
    });
  };

  const addBudgetForCategory = () => {
    if (!selectedCategoryToAdd) return;
    if (localBudgets.some(b => b.category === selectedCategoryToAdd)) return;
    const newBudget: Budget = { category: selectedCategoryToAdd, limit: 0, description: '' };
    setLocalBudgets([newBudget, ...localBudgets]);
    setSelectedCategoryToAdd('');
  };

  const deleteBudget = (index: number) => {
    const b = localBudgets[index];
    if (confirm(`确定要移除 "${b.category}" 的年度预算设置吗？`)) {
      setLocalBudgets(localBudgets.filter((_, i) => i !== index));
    }
  };

  const addCategory = () => {
    const name = newCatName.trim();
    if (!name) return;
    const type = budgetCategoryFlow ? 'expense' : activeCategoryType;
    if (localCategories.some(c => c.name === name && c.type === type)) {
      setSettingsError('该分类已存在。');
      return;
    }
    setSettingsError('');
    setLocalCategories([{ id: uuidv4(), name, type, isDefault: false, subTags: [] }, ...localCategories]);
    if (budgetCategoryFlow) {
      if (!localBudgets.some(b => b.category === name)) setLocalBudgets([{ category: name, limit: 0, description: '' }, ...localBudgets]);
      setBudgetCategoryFlow(false);
      setActiveTab('budgets');
    }
    setNewCatName('');
  };

  const deleteCategory = (id: string) => {
    if (localCategories.length <= 1) {
      setSettingsError('账本至少需要保留一个分类。');
      return;
    }
    const category = localCategories.find(c => c.id === id);
    if (!category) return;
    const hasBudget = category.type === 'expense' && localBudgets.some(b => b.category === category.name);
    if (confirm(`移除「${category.name}」分类${hasBudget ? '及其年度预算' : ''}？已入账流水会保留原分类。`)) {
      setLocalCategories(localCategories.filter(c => c.id !== id));
      if (hasBudget) setLocalBudgets(localBudgets.filter(b => b.category !== category.name));
      if (tagEdit?.categoryId === id) setTagEdit(null);
    }
  };

  const renameSubTag = () => {
    if (!tagEdit) return;
    const { categoryId, original, value } = tagEdit;
    const name = value.trim();
    if (!name) return;
    const category = localCategories.find(item => item.id === categoryId);
    if (name !== original && category?.subTags?.includes(name)) {
      setSettingsError('这个分类已经有同名标签。');
      return;
    }
    setLocalCategories(prev => prev.map(item => item.id === categoryId
      ? { ...item, subTags: (item.subTags ?? []).map(tag => tag === original ? name : tag) } : item));
    setTagEdit(null);
    setSettingsError('');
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
    if (tagEdit) { setSettingsError('请先保存或取消正在编辑的标签。'); return; }
    if (localBudgets.some(b => !Number.isFinite(b.limit) || b.limit < 0)) {
      setActiveTab('budgets');
      setSettingsError('预算金额必须是大于或等于零的数字。');
      return;
    }
    setSettingsError('');
    setIsSaving(true);
    try {
      // 串行保存以定位具体哪个表报错，或者用 Promise.allSettled
      const previous = new Map(initialBudgets.current.map(budget => [budget.category, budget]));
      if (localBudgets.length !== previous.size ||
          localBudgets.some(budget => JSON.stringify(budget) !== JSON.stringify(previous.get(budget.category)))) {
        await onSaveBudgets(localBudgets, initialBudgets.current.filter(old => !localBudgets.some(b => b.category === old.category)).map(b => b.category));
        initialBudgets.current = localBudgets;
      }
      if (JSON.stringify(localCategories) !== JSON.stringify(initialCategories.current)) {
        await onSaveCategories(localCategories, initialCategories.current.filter(old => !localCategories.some(c => c.id === old.id)).map(c => c.id));
        initialCategories.current = localCategories;
      }
      const order = localBudgets.map(budget => budget.category);
      if (JSON.stringify(order) !== JSON.stringify(orderedBudgets(budgets).map(budget => budget.category))) {
        localStorage.setItem(budgetOrderKey, JSON.stringify(order));
      }
      onClose();
    } catch (error: any) {
      console.error('Save Settings Error Object:', error);
      const msg = error.message || '未知数据库错误';
      setSettingsError(`保存未完成：${msg}。请重试。`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="ledger-settings fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" role="dialog" aria-modal="true" aria-label="账本设置">
      <GlassCard className="w-full max-w-3xl bg-[#fffefb]" title="账本设置">
        <div className="flex gap-2 mb-4 border-b border-[#e6dfd3] pb-1 overflow-x-auto">
          {(['budgets', 'categories', 'data'] as Tab[]).map((tab) => (
            <button 
              key={tab}
              disabled={isSaving}
              onClick={() => { setActiveTab(tab); setBudgetCategoryFlow(false); setSettingsError(''); }}
              className={`px-4 py-2 rounded-t-lg font-medium transition-colors whitespace-nowrap ${
                activeTab === tab ? 'bg-[#faeae2] text-[#c85a32] border-b-2 border-[#c85a32]' : 'text-[#7b6f63] hover:bg-[#faf7f2]'
              }`}
            >
              {tab === 'budgets' ? '年度预算' : tab === 'categories' ? '分类管理' : '数据管理'}
            </button>
          ))}
        </div>

        {settingsError && <p className="mb-3 text-sm text-red-700" role="alert">{settingsError}</p>}
        <fieldset ref={settingsScroll} disabled={isSaving} className="ledger-settings-body overflow-y-auto pr-1 custom-scrollbar">
          {activeTab === 'budgets' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 p-3 bg-[#faf7f2] rounded-xl border border-[#e6dfd3] items-center">
                 <select aria-label="选择要添加预算的分类" value={selectedCategoryToAdd} onChange={(e) => setSelectedCategoryToAdd(e.target.value)} className="min-w-0 flex-1 px-2 bg-[#fffefb] border border-[#e6dfd3] rounded-lg text-[#2c241e]">
                    <option value="">选择已有分类添加预算...</option>
                    {localCategories.filter(c => c.type === 'expense' && !localBudgets.some(b => b.category === c.name)).map(c => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                 </select>
                 <button onClick={addBudgetForCategory} disabled={!selectedCategoryToAdd} className="px-3 bg-[#243d30] text-[#fffefb] rounded-lg disabled:opacity-50">添加预算</button>
                 <button className="w-full text-left text-sm text-[#c85a32] font-medium" onClick={() => {
                   setSettingsError(''); setBudgetCategoryFlow(true); setActiveCategoryType('expense'); setActiveTab('categories');
                 }}>＋ 新建分类并添加预算</button>
              </div>
              {!localBudgets.length && <p className="text-sm text-gray-600">还没有年度预算，可以从上方添加。</p>}
              {localBudgets.length > 1 && <p className="text-sm text-gray-600">按住左侧手柄上下拖动，保存后记住顺序。</p>}
              <div ref={budgetRows} className="space-y-3">
              {localBudgets.map((budget, index) => (
                  <div key={budget.category} data-budget-drop={dropTarget?.to === index && dropTarget.from !== index
                    ? (dropTarget.from < index ? 'after' : 'before') : undefined}
                    className="ledger-budget-card p-3 bg-white border border-gray-200 rounded-lg flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1">
                          <button type="button" className="ledger-budget-grip" aria-label={`拖动排序：${budget.category}，可用上下方向键`}
                            disabled={localBudgets.length < 2}
                            onKeyDown={event => {
                              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                              event.preventDefault();
                              moveBudget(index, index + (event.key === 'ArrowUp' ? -1 : 1));
                            }}
                            onPointerDown={event => {
                              if (event.button !== 0 || drag.current) return;
                              event.currentTarget.setPointerCapture(event.pointerId);
                              drag.current = { from: index, to: index, pointerId: event.pointerId, y: event.clientY, frame: requestAnimationFrame(trackBudgetDrag) };
                              setDropTarget({ from: index, to: index });
                            }}
                            onPointerMove={event => { if (drag.current?.pointerId === event.pointerId) drag.current.y = event.clientY; }}
                            onPointerUp={event => finishBudgetDrag(event, false)}
                            onPointerCancel={event => finishBudgetDrag(event, true)}
                            onLostPointerCapture={event => finishBudgetDrag(event, true)}>
                            <GripVertical size={18} aria-hidden="true" />
                          </button>
                          <span className="font-medium text-gray-700">{budget.category}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-gray-400 text-sm">¥</span>
                            <input aria-label={`${budget.category}预算金额`} type="number" min="0" step="0.01" inputMode="decimal" value={budget.limit} onChange={(e) => handleBudgetChange(index, 'limit', e.target.value)} className="w-24 px-2 bg-gray-50 border border-gray-200 rounded-lg text-right font-mono"/>
                            <button aria-label={`删除${budget.category}预算`} onClick={() => deleteBudget(index)} className="px-3 text-gray-600 hover:text-red-700 rounded-lg"><Trash2 size={16} /></button>
                        </div>
                    </div>
                    <input aria-label={`${budget.category}预算说明`} type="text" placeholder="预算说明（选填）" value={budget.description || ''} onChange={(e) => handleBudgetChange(index, 'description', e.target.value)} className="w-full px-2 text-gray-700 bg-gray-50 rounded"/>
                  </div>
              ))}
              </div>
            </div>
          )}

          {activeTab === 'categories' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3 p-1">
                {!budgetCategoryFlow && <div className="flex bg-gray-100 p-1 rounded-lg">
                   <button onClick={() => setActiveCategoryType('expense')} className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${activeCategoryType === 'expense' ? 'bg-white text-red-500 shadow-sm' : 'text-gray-500'}`}>支出</button>
                   <button onClick={() => setActiveCategoryType('income')} className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${activeCategoryType === 'income' ? 'bg-white text-green-500 shadow-sm' : 'text-gray-500'}`}>收入</button>
                </div>}
                <form className="flex flex-1 gap-2" onSubmit={e => { e.preventDefault(); addCategory(); }}>
                   <input type="text" aria-label="新分类名称" placeholder={budgetCategoryFlow ? '新支出分类名称' : '新分类名称'} maxLength={40} value={newCatName} onChange={(e) => setNewCatName(e.target.value)} className="w-full min-w-0 px-2 bg-white border border-gray-200 rounded-lg"/>
                   <button type="submit" disabled={!newCatName.trim()} className="shrink-0 px-3 bg-[#243d30] text-white rounded-md disabled:opacity-50">{budgetCategoryFlow ? '创建并添加预算' : '添加分类'}</button>
                </form>
              </div>
              <div className="space-y-2">
                {localCategories.filter(c => c.type === activeCategoryType).map(cat => (
                  <div key={cat.id} className="p-3 hover:bg-gray-50 rounded-lg group border border-transparent hover:border-gray-100 transition-all">
                     <div className="flex justify-between items-center">
                        <span className="text-gray-700 font-medium">{cat.name}</span>
                        <button aria-label={`删除分类${cat.name}`} onClick={() => deleteCategory(cat.id)} className="px-3 text-gray-600 hover:text-red-700"><Trash2 size={16} /></button>
                     </div>
                     <div className="flex flex-wrap items-center gap-2 mt-2">
                        {(Array.isArray(cat.subTags) ? cat.subTags : []).map(tag => (
                            <span key={tag} className="text-sm bg-white border border-gray-200 rounded-md flex items-center">
                              <button className="px-2 flex items-center gap-1" aria-label={`编辑${cat.name}标签${tag}`} onClick={() => { setSettingsError(''); setTagEdit({ categoryId: cat.id, original: tag, value: tag }); }}>
                                #{tag} <Pencil size={13} />
                              </button>
                              <button className="px-2" aria-label={`删除${cat.name}标签${tag}`} onClick={() => {
                                if (tagEdit?.categoryId === cat.id && tagEdit.original === tag) setTagEdit(null);
                                removeSubTag(cat.id, tag);
                              }}><X size={15} /></button>
                            </span>
                        ))}
                        <form className="flex gap-2" onSubmit={e => {
                          e.preventDefault();
                          const input = e.currentTarget.elements.namedItem('newTag') as HTMLInputElement;
                          addSubTag(cat.id, input.value); input.value = '';
                        }}>
                          <input name="newTag" aria-label={`${cat.name}新标签`} maxLength={30} placeholder="新标签" className="w-28 px-2 bg-gray-100 rounded-md"/>
                          <button type="submit" aria-label={`添加${cat.name}标签`} className="px-3"><Plus size={16} /></button>
                        </form>
                     </div>
                     {tagEdit?.categoryId === cat.id && <form className="mt-2 flex gap-2" onSubmit={e => { e.preventDefault(); renameSubTag(); }}>
                       <input aria-label="标签名称" maxLength={30} value={tagEdit.value} onChange={e => setTagEdit({ ...tagEdit, value: e.target.value })} className="min-w-0 flex-1 border border-gray-200 px-2 rounded-md"/>
                       <button type="submit" disabled={!tagEdit.value.trim()} className="px-2 text-[#c85a32] font-medium">确认改名</button>
                       <button type="button" className="px-2" onClick={() => setTagEdit(null)}>取消</button>
                     </form>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'data' && (
            <div className="space-y-6">
               <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div onClick={exportTransactions} className="p-6 bg-white border border-gray-200 rounded-2xl flex flex-col items-center gap-3 cursor-pointer hover:border-[#c85a32]/50 hover:shadow-md transition-all group">
                    <div className="p-3 bg-[#faeae2] rounded-xl text-[#c85a32] group-hover:bg-[#243d30] group-hover:text-[#fffefb] transition-all"><Download size={24} /></div>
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
        </fieldset>

        <div className="pt-4 mt-2 border-t border-[#e6dfd3] flex justify-end gap-3 shrink-0">
           <button onClick={onClose} disabled={isSaving} className="px-5 py-2.5 text-[#7b6f63] font-medium hover:bg-[#faf7f2] rounded-xl disabled:opacity-50 transition-all">取消</button>
           <button onClick={handleSaveAll} disabled={isSaving} className="px-6 py-2.5 bg-[#243d30] text-[#fffefb] rounded-xl font-medium hover:bg-[#182b21] shadow-md flex items-center gap-2 disabled:opacity-50 transition-all min-w-[120px] justify-center active:scale-95">
               {isSaving ? <><Loader2 size={18} className="animate-spin" /> 保存中...</> : <><Save size={18} /> 保存更改</>}
           </button>
        </div>
      </GlassCard>
    </div>
  );
};
