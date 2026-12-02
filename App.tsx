import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Member, Transaction, Budget, CategoryItem, TransactionType } from './types';
import { BillReviewItem } from './billImportTypes';
import { billItemToTransaction } from './services/billImportReview';
import { 
  fetchAllData,
  addTransactionToCloud,
  addImportedTransactionToLedger,
  undoImportedTransactionFromLedger,
  updateTransactionInCloud,
  deleteTransactionFromCloud,
  importTransactionsToCloud,
  saveBudgetsToCloud,
  saveCategoriesToCloud,
  saveMembersToCloud,
  getLastUserId, 
  saveLastUserId,
  subscribeToChanges,
  hasLocalData,
  migrateLocalDataToCloud
} from './services/storageService';
import { isSupabaseConfigured } from './services/supabaseClient';

import { TransactionForm } from './components/TransactionForm';
import { TransactionList } from './components/TransactionList';
import { Dashboard, matchesAnalysisFilters } from './components/Dashboard';
import { SettingsPanel } from './components/SettingsPanel';
import { GlassCard } from './components/GlassCard';
import { LogOut, Plus, Settings, ChevronDown, Database, AlertCircle, UploadCloud, BookOpen, BarChart3, CalendarDays, Pencil, ScanLine, FileUp } from 'lucide-react';
import './ledger.css';
import { INITIAL_CATEGORIES, DEFAULT_BUDGETS } from './constants';

const BillImport = lazy(() => import('./components/BillImport').then(module => ({ default: module.BillImport })));

const App: React.FC = () => {
  // Global Data
  const [members, setMembers] = useState<Member[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  
  // Loading State
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  
  // Migration State
  const [canMigrate, setCanMigrate] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);

  // Session State
  const [currentUser, setCurrentUser] = useState<Member | null>(null);
  
  // Login State
  const [selectedIdentity, setSelectedIdentity] = useState<string>('主人');

  // View State
  const [showAddForm, setShowAddForm] = useState(false);
  const [showBillImport, setShowBillImport] = useState(false);
  const billImportSync = useRef({ open: false, refreshNeeded: false });
  const [entryMode, setEntryMode] = useState<'manual' | 'image'>('manual');
  const [activeView, setActiveView] = useState<'ledger' | 'analysis'>('ledger');
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [currentDateStr, setCurrentDateStr] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  const [filterMemberId, setFilterMemberId] = useState('all');
  const [analysisCategory, setAnalysisCategory] = useState('');
  const [analysisTag, setAnalysisTag] = useState('');


  const loadData = useCallback(async (isSilent = false) => {
    if (!isSilent) setIsLoading(true);
    else setIsSyncing(true);
    setErrorMsg(null);

    try {
      const data = await fetchAllData();
      
      setTransactions(data.transactions);
      setBudgets(data.budgets);
      setCategories(data.categories);
      setMembers(data.members);
      
      // Check for migration possibility: Cloud is empty but Local has data
      if (isSupabaseConfigured() && data.transactions.length === 0 && hasLocalData()) {
        setCanMigrate(true);
      } else {
        setCanMigrate(false);
      }

      return data;
    } catch (err: any) {
      console.error("Load Data Failed:", err);
      // Simplify the error message for display
      let msg = err.message || "无法连接到云端数据库";
      
      if (msg.includes("userId") || msg.includes("column")) {
          msg = "数据库表结构过时，缺少 'userId' 字段。";
      }
      
      setErrorMsg(msg);
      
      // Fallback data
      setTransactions([]);
      setBudgets(DEFAULT_BUDGETS);
      setCategories(INITIAL_CATEGORIES);
      setMembers([]);
      
      return null;
    } finally {
      if (!isSilent) setIsLoading(false);
      else setIsSyncing(false);
    }
  }, []);

  // Initialization & Realtime Subscription
  useEffect(() => {
    setDbConfigured(isSupabaseConfigured());
    
    // Initial Load
    loadData(false).then((data) => {
      if (data) {
        const lastUserId = getLastUserId();
        if (lastUserId && data.members.length > 0) {
          const found = data.members.find(m => m.id === lastUserId);
          if (found) setCurrentUser(found);
        }
      }
    });

    const unsubscribe = subscribeToChanges(() => {
        if (billImportSync.current.open) {
          billImportSync.current.refreshNeeded = true;
          return;
        }
        loadData(true);
    });

    return () => {
        unsubscribe();
    };
  }, [loadData]);

  // --- Actions ---

  const handleEnterLedger = async () => {
    let targetMember = members.find(m => m.name === selectedIdentity);

    if (!targetMember) {
      const hostUser: Member = { id: uuidv4(), name: '主人', role: 'admin' };
      const rongUser: Member = { id: uuidv4(), name: '荣荣', role: 'admin' };
      
      const newMembers = [...members];
      let added = false;
      
      if (!newMembers.some(m => m.name === '主人')) { newMembers.push(hostUser); added = true; }
      if (!newMembers.some(m => m.name === '荣荣')) { newMembers.push(rongUser); added = true; }

      if (added) {
          setMembers(newMembers);
          await saveMembersToCloud(newMembers);
      }
      targetMember = newMembers.find(m => m.name === selectedIdentity);
    }

    if (targetMember) {
      loginUser(targetMember);
    }
  };

  const loginUser = (member: Member) => {
    setCurrentUser(member);
    saveLastUserId(member.id);
  };

  const handleLogout = () => {
    setCurrentUser(null);
    saveLastUserId(null);
  };

  // Safe wrapper for async actions - now returns the promise
  const safeAction = async (action: () => Promise<void>) => {
      try {
          await action();
          setErrorMsg(null); 
      } catch (err: any) {
          console.error(err);
          setErrorMsg(err.message);
          throw err; // Re-throw to let caller handle it
      }
  };

  const handleSaveTransaction = async (formData: Omit<Transaction, 'id' | 'userId' | 'userName'>) => {
    if (!currentUser) throw new Error('请选择身份后再记账。');

    if (editingTransaction) {
        // UPDATE Existing
        const updatedTx: Transaction = {
            ...editingTransaction,
            ...formData,
        };
        
        await safeAction(() => updateTransactionInCloud(updatedTx));
        setTransactions(prev => prev.map(t => t.id === updatedTx.id ? updatedTx : t));
        setEditingTransaction(null);
    } else {
        // CREATE New
        const tx: Transaction = {
            ...formData,
            id: uuidv4(),
            userId: currentUser.id,
            userName: currentUser.name
        };
        
        await safeAction(() => addTransactionToCloud(tx));
        setTransactions(prev => [tx, ...prev.filter(t => t.id !== tx.id)]);
    }
  };

  const handleSaveBillItem = async (item: BillReviewItem) => {
    if (!currentUser) throw new Error('请选择身份后再记账。');
    if (item.reviewOnly) throw new Error('这笔流水需要与原订单核对。');
    if (!categories.some(category => category.type === item.type && category.name === item.category)) {
      throw new Error('请选择对应的收支分类。');
    }
    if (!Number.isSafeInteger(item.amountCents) || item.amountCents <= 0) {
      throw new Error('请输入有效的交易金额。');
    }
    const date = new Date(`${item.date}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== item.date) {
      throw new Error('请选择有效的交易日期。');
    }
    if (item.time && !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(item.time)) {
      throw new Error('请输入有效的交易时间。');
    }

    const result = await addImportedTransactionToLedger(billItemToTransaction(item, currentUser));
    setTransactions(previous => [result.transaction, ...previous.filter(transaction => transaction.id !== result.transaction.id)]);
    return result;
  };

  const handleUndoBillItem = async (item: BillReviewItem) => {
    if (!currentUser) throw new Error('请选择身份后再记账。');
    const removed = await undoImportedTransactionFromLedger(billItemToTransaction(item, currentUser));
    if (removed) setTransactions(previous => previous.filter(transaction => transaction.id !== item.id));
    return removed;
  };

  const openBillImport = () => {
    billImportSync.current.open = true;
    setShowBillImport(true);
  };

  const closeBillImport = () => {
    const { refreshNeeded } = billImportSync.current;
    billImportSync.current = { open: false, refreshNeeded: false };
    setShowBillImport(false);
    if (refreshNeeded) void loadData(true);
  };

  const handleEditTransaction = (transaction: Transaction) => {
      setEntryMode('manual');
      setEditingTransaction(transaction);
      setShowAddForm(true);
  };

  const handleImportTransactions = (importedData: Omit<Transaction, 'id' | 'userId' | 'userName'>[]) => {
    if (!currentUser) return;
    const newTransactions = importedData.map(item => ({
      ...item,
      id: uuidv4(),
      userId: currentUser.id,
      userName: currentUser.name
    }));

    const updated = [...newTransactions, ...transactions];
    setTransactions(updated);

    safeAction(async () => importTransactionsToCloud(newTransactions));
  };

  const handleDeleteTransaction = (id: string) => {
    if (confirm("确定要删除这条记录吗？")) {
      const updated = transactions.filter(t => t.id !== id);
      setTransactions(updated);
      safeAction(async () => deleteTransactionFromCloud(id));
    }
  };

  const handleAddCategoryTag = (categoryName: string, type: TransactionType, newTag: string) => {
    const updatedCategories = categories.map(c => {
      if (c.name === categoryName && c.type === type) {
        const currentTags = Array.isArray(c.subTags) ? c.subTags : [];
        if (!currentTags.includes(newTag)) {
          return { ...c, subTags: [...currentTags, newTag] };
        }
      }
      return c;
    });
    setCategories(updatedCategories);
    safeAction(async () => saveCategoriesToCloud(updatedCategories));
  };

  const saveBillCategoryTag = async (categoryId: string, tag: string) => {
    const category = categories.find(item => item.id === categoryId);
    if (!category) throw new Error('这个分类已不存在。');
    if (category.subTags?.includes(tag)) return;

    const addTag = (items: CategoryItem[]) => items.map(item => item.id === categoryId
      ? { ...item, subTags: [...new Set([...(item.subTags ?? []), tag])] } : item);
    await saveCategoriesToCloud(addTag(categories));
    setCategories(addTag);
  };

  const handleSaveBudgets = async (newBudgets: Budget[], removed: string[]) => {
    await safeAction(() => saveBudgetsToCloud(newBudgets, removed));
    setBudgets(newBudgets);
  };

  const handleSaveCategories = async (newCats: CategoryItem[], removed: string[]) => {
    await safeAction(() => saveCategoriesToCloud(newCats, removed));
    setCategories(newCats);
  };

  const handleMigrate = async () => {
    if (!currentUser) return;
    if (!confirm("确定要上传本地旧数据到云端吗？这将会合并数据。")) return;
    
    setIsMigrating(true);
    try {
        const count = await migrateLocalDataToCloud(currentUser);
        alert(`成功同步 ${count} 条记录到云端！`);
        setCanMigrate(false); 
        loadData(false); 
    } catch (e: any) {
        alert("同步失败: " + e.message);
        setErrorMsg(e.message);
    } finally {
        setIsMigrating(false);
    }
  };

  // --- Render Logic ---

  if (isLoading) {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center bg-gray-100 text-gray-500 gap-4">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
              <p>正在同步云端数据...</p>
          </div>
      );
  }

  // Helper to render SQL Fix Box
  const renderErrorBox = () => (
      errorMsg && (
        <div className="fixed top-0 left-0 right-0 z-[100] p-4 flex justify-center pointer-events-none">
            <div className="bg-red-50 border border-red-200 shadow-2xl rounded-xl p-4 max-w-2xl w-full pointer-events-auto">
                <div className="flex items-start gap-3">
                    <div className="bg-red-100 p-2 rounded-full text-red-600 mt-1">
                        <AlertCircle size={20} />
                    </div>
                    <div className="flex-1">
                        <h3 className="font-bold text-red-800 text-lg mb-1">数据库连接出错</h3>
                        <p className="text-red-700 mb-3">{errorMsg}</p>
                        
                        {(errorMsg.includes('userId') || errorMsg.includes('column') || errorMsg.includes('subTags')) && (
                            <div className="bg-white border border-red-200 rounded-lg p-3 text-xs font-mono text-gray-600 overflow-x-auto">
                                <p className="mb-2 font-sans font-bold text-gray-700">请在 Supabase SQL Editor 中运行以下命令以修复表结构：</p>
                                <pre className="select-all">
{`alter table transactions add column if not exists "userId" text;
alter table transactions add column if not exists "userName" text;
alter table transactions add column if not exists "tags" text[];
alter table categories add column if not exists "subTags" text[];`}
                                </pre>
                            </div>
                        )}
                        <div className="mt-3 text-right">
                           <button onClick={() => setErrorMsg(null)} className="text-sm text-red-600 hover:text-red-800 underline">关闭提示</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
      )
  );

  // 1. Login Screen
  if (!currentUser) {
    return (
      <div 
        className="ledger-shell ledger-login"
      >
        
        {renderErrorBox()}

        <GlassCard className="w-full max-w-sm z-10 text-center py-12 px-8 bg-white/20 backdrop-blur-xl border-white/30 shadow-2xl relative">
          
          {!dbConfigured && (
              <div className="absolute -top-16 left-0 right-0 bg-yellow-100 text-yellow-800 p-2 rounded-lg text-xs mb-4 flex items-center justify-center gap-2 shadow-lg">
                  <AlertCircle size={16} />
                  <span>未配置数据库，数据仅存储在本地</span>
              </div>
          )}

          <BookOpen className="mx-auto mb-4" size={34} aria-hidden="true" />
          <h1 className="text-3xl font-bold mb-8">M.S 家庭记账本</h1>
          
          <div className="space-y-6">
            <div className="flex flex-col items-center">
              <span className="text-gray-800 font-medium mb-3">选择身份</span>
              <div className="relative group w-48">
                <select 
                  value={selectedIdentity}
                  onChange={(e) => setSelectedIdentity(e.target.value)}
                  className="w-full appearance-none bg-white/70 border border-white/60 text-gray-800 text-base rounded-xl px-4 py-2.5 pr-8 outline-none focus:ring-2 focus:ring-indigo-300 transition-all font-medium text-center cursor-pointer hover:bg-white/90 shadow-inner"
                >
                  <option value="主人">主人</option>
                  <option value="荣荣">荣荣</option>
                </select>
                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-gray-600 transition-transform group-hover:translate-y-[-40%]">
                  <ChevronDown size={18} />
                </div>
              </div>
            </div>

            <button
              onClick={handleEnterLedger}
              className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-lg transition-all shadow-lg hover:shadow-indigo-500/40 hover:-translate-y-0.5 active:scale-95"
            >
              进入账本
            </button>
          </div>
        </GlassCard>
      </div>
    );
  }

  const visible = transactions.filter(t => t.date.startsWith(currentDateStr));
  const analysisRows = visible.filter(t => matchesAnalysisFilters(t, filterMemberId, analysisCategory, analysisTag));
  const categoryOptions = [...new Set([...categories.map(c => c.name), ...transactions.map(t => t.category)])]
    .filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const tagOptions = [...new Set([
    ...categories.filter(c => !analysisCategory || c.name === analysisCategory).flatMap(c => c.subTags ?? []),
    ...transactions.filter(t => !analysisCategory || t.category === analysisCategory).flatMap(t => t.tags ?? []),
  ])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const total = (type: TransactionType) => visible.filter(t => t.type === type).reduce((sum, t) => sum + t.amount, 0);
  const income = total('income');
  const expense = total('expense');
  const year = currentDateStr.slice(0, 4);
  const budgetLimit = budgets.reduce((sum, b) => sum + b.limit, 0);
  const budgetSpent = transactions.filter(t => t.type === 'expense' && t.date.startsWith(year)
    && budgets.some(b => b.category === t.category)).reduce((sum, t) => sum + t.amount, 0);
  const budgetPercent = budgetLimit > 0 ? Math.round(budgetSpent / budgetLimit * 100) : 0;
  const money = (value: number) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(value);
  const startEntry = (mode: 'manual' | 'image') => {
    setEntryMode(mode);
    setEditingTransaction(null);
    setShowAddForm(true);
  };

  return (
    <div className="ledger-shell">
      {renderErrorBox()}
      <main className="ledger-main">
        <header className="ledger-header">
          <div className="ledger-brand">
            <BookOpen size={24} aria-hidden="true" />
            <h1>M.S 家庭记账本</h1>
          </div>
          <div className="ledger-header-actions">
            <span className="ledger-identity">{currentUser.name}</span>
            {currentUser.name === '主人' && <button onClick={() => setShowSettings(true)} aria-label="账本设置"><Settings size={19} /></button>}
            <button onClick={handleLogout} aria-label="退出账本"><LogOut size={19} /></button>
          </div>
        </header>
        <div className="ledger-toolbar">
          <label className="ledger-period"><CalendarDays size={17} aria-hidden="true" />
            <input aria-label={viewMode === 'month' ? '选择月份' : '选择年份'} type={viewMode === 'month' ? 'month' : 'number'}
              min={viewMode === 'year' ? 2000 : undefined} max={viewMode === 'year' ? 2099 : undefined}
              value={currentDateStr} onChange={e => setCurrentDateStr(e.target.value)} />
          </label>
          <div className="ledger-segment" aria-label="统计周期">
            <button aria-pressed={viewMode === 'month'} onClick={() => {
              if (viewMode === 'month') return;
              setCurrentDateStr(/^\\d{4}$/.test(year) ? year + '-01' : new Date().toISOString().slice(0, 7));
              setViewMode('month');
            }}>月</button>
            <button aria-pressed={viewMode === 'year'} onClick={() => {
              if (viewMode === 'year') return;
              setCurrentDateStr(year || String(new Date().getFullYear()));
              setViewMode('year');
            }}>年</button>
          </div>
          <span className="ledger-sync"><Database size={13} />{errorMsg ? '同步异常' : isSyncing ? '同步中' : dbConfigured ? '云同步' : '本地'}</span>
        </div>

        {canMigrate && !errorMsg && <button className="ledger-migrate" disabled={isMigrating} onClick={handleMigrate}>
          <UploadCloud size={17} />{isMigrating ? '上传中…' : '上传本地旧数据'}
        </button>}

        {activeView === 'ledger' ? <>
          <section className="ledger-summary" aria-labelledby="expense-title">
            <div className="ledger-summary-content">
              <h2 id="expense-title">{viewMode === 'month' ? '本月' : '本年'}支出</h2>
              <p className="ledger-amount">{money(expense)}</p>
              <div className="ledger-balance"><span>收入 <b>{money(income)}</b></span><span>结余 <b>{money(income - expense)}</b></span></div>
              <button className="ledger-budget" onClick={() => setActiveView('analysis')}>
                <span>年度预算 <b>{budgetLimit > 0 ? budgetPercent + '%' : '未设置'}</b></span>
                <span className="ledger-track"><span style={{ width: Math.max(0, Math.min(budgetPercent, 100)) + '%' }} /></span>
              </button>
            </div>
          </section>
          <section className="ledger-tools" aria-label="记账工具">
            <button onClick={() => startEntry('image')}><ScanLine size={21} />识别账单截图</button>
            <button className="ledger-import" onClick={openBillImport}><FileUp size={19} />导入账单</button>
            <button onClick={() => startEntry('manual')}><Pencil size={18} />手动记账</button>
          </section>
          <TransactionList transactions={visible} onDelete={handleDeleteTransaction} onEdit={handleEditTransaction} canEdit />
        </> : (
          <section className="ledger-analysis" aria-label="收支分析">
            <h2>收支分析</h2>
            <details className="ledger-analysis-disclosure">
              <summary>筛选 <span>{[analysisCategory, analysisTag, filterMemberId === 'all' ? '' : members.find(member => member.id === filterMemberId)?.name].filter(Boolean).join(' · ') || '全部账目'}</span></summary>
              <div className="ledger-analysis-filters" aria-label="分析筛选">
              <label>分类<select value={analysisCategory} onChange={e => {
                setAnalysisCategory(e.target.value);
                setAnalysisTag('');
              }}>
                <option value="">全部分类</option>
                {categoryOptions.map(name => <option key={name} value={name}>{name}</option>)}
              </select></label>
              <label>标签<select value={analysisTag} onChange={e => setAnalysisTag(e.target.value)}>
                <option value="">全部标签</option>
                {tagOptions.map(tag => <option key={tag} value={tag}>{tag}</option>)}
              </select></label>
              <label>记录人<select value={filterMemberId} onChange={e => setFilterMemberId(e.target.value)}>
                <option value="all">全家</option>
                {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
              </select></label>
              <button type="button" onClick={() => {
                setAnalysisCategory(''); setAnalysisTag(''); setFilterMemberId('all');
              }}>清除筛选</button>
              </div>
            </details>
            <Dashboard transactions={transactions} budgets={budgets} currentDateStr={currentDateStr}
              viewMode={viewMode} members={members} selectedMemberId={filterMemberId}
              selectedCategory={analysisCategory} selectedTag={analysisTag} />
            <details className="ledger-analysis-disclosure">
              <summary>查看流水 <span>{analysisRows.length} 笔</span></summary>
              <TransactionList transactions={analysisRows} onDelete={handleDeleteTransaction} onEdit={handleEditTransaction} canEdit />
            </details>
          </section>
        )}

        <nav className="ledger-nav" aria-label="账本导航">
          <button aria-current={activeView === 'ledger' ? 'page' : undefined} onClick={() => setActiveView('ledger')}><BookOpen size={20} />账本</button>
          <button className="ledger-nav-add" onClick={() => startEntry('manual')}><Plus size={22} />记一笔</button>
          <button aria-current={activeView === 'analysis' ? 'page' : undefined} onClick={() => setActiveView('analysis')}><BarChart3 size={20} />分析</button>
        </nav>

        {/* Modals */}
        {showBillImport && (
          <Suspense fallback={<div className="ledger-import-loading" role="status">正在打开账单导入…</div>}>
            <BillImport
              key={currentUser.id}
              memberId={currentUser.id}
              categories={categories}
              budgets={budgets}
              transactions={transactions}
              onSave={handleSaveBillItem}
              onUndoSave={handleUndoBillItem}
              onCloudTransactions={(added, removed) => setTransactions(previous => {
                const affected = new Set([...removed, ...added.map(transaction => transaction.id)]);
                return [...added, ...previous.filter(transaction => !affected.has(transaction.id))];
              })}
              onAddTag={saveBillCategoryTag}
              onClose={closeBillImport}
            />
          </Suspense>
        )}

        {showAddForm && (
          <TransactionForm 
            entryMode={entryMode}
            categories={categories}
            initialData={editingTransaction || undefined}
            onSubmit={handleSaveTransaction} 
            onAddCategoryTag={handleAddCategoryTag}
            onClose={() => {
                setShowAddForm(false);
                setEditingTransaction(null);
            }} 
          />
        )}

        {showSettings && (
          <SettingsPanel
            transactions={transactions}
            budgets={budgets}
            categories={categories}
            onSaveBudgets={handleSaveBudgets}
            onSaveCategories={handleSaveCategories}
            onImportTransactions={handleImportTransactions}
            onClose={() => setShowSettings(false)}
          />
        )}
      </main>
    </div>
  );
};

export default App;
