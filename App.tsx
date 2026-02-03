import React, { useState, useEffect, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Member, Transaction, Budget, CategoryItem, TransactionType } from './types';
import { 
  fetchAllData,
  addTransactionToCloud,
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
import { Dashboard } from './components/Dashboard';
import { SettingsPanel } from './components/SettingsPanel';
import { GlassCard } from './components/GlassCard';
import { LogOut, Plus, Settings, ChevronDown, Database, AlertCircle, RefreshCw, WifiOff, UploadCloud, Terminal } from 'lucide-react';
import { INITIAL_CATEGORIES, DEFAULT_BUDGETS } from './constants';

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
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [currentDateStr, setCurrentDateStr] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  const [filterMemberId, setFilterMemberId] = useState<string>('all');

  // Background Image URL
  const BACKGROUND_IMAGE_URL = 'https://images.unsplash.com/photo-1490806843957-31f4c9a91c65?q=80&w=2070&auto=format&fit=crop';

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
      if (data.transactions.length === 0 && hasLocalData()) {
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
        console.log('Remote change detected, refreshing data...');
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

  // Safe wrapper for async actions
  const safeAction = async (action: () => Promise<void>) => {
      try {
          await action();
          setErrorMsg(null); // Clear previous errors if success
      } catch (err: any) {
          console.error(err);
          setErrorMsg(err.message);
      }
  };

  const handleSaveTransaction = (formData: Omit<Transaction, 'id' | 'userId' | 'userName'>) => {
    if (!currentUser) return;

    if (editingTransaction) {
        // UPDATE Existing
        const updatedTx: Transaction = {
            ...editingTransaction,
            ...formData,
            // Keep original user details for now, or could update to current editor
            // userName: currentUser.name 
        };
        
        // Optimistic
        setTransactions(prev => prev.map(t => t.id === updatedTx.id ? updatedTx : t));
        
        safeAction(async () => updateTransactionInCloud(updatedTx));
        setEditingTransaction(null);
    } else {
        // CREATE New
        const tx: Transaction = {
            ...formData,
            id: uuidv4(),
            userId: currentUser.id,
            userName: currentUser.name
        };
        
        // Optimistic Update
        const updated = [tx, ...transactions];
        setTransactions(updated);
        
        safeAction(async () => addTransactionToCloud(tx));
    }
  };

  const handleEditTransaction = (transaction: Transaction) => {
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
        const currentTags = c.subTags || [];
        if (!currentTags.includes(newTag)) {
          return { ...c, subTags: [...currentTags, newTag] };
        }
      }
      return c;
    });
    setCategories(updatedCategories);
    safeAction(async () => saveCategoriesToCloud(updatedCategories));
  };

  const handleSaveBudgets = (newBudgets: Budget[]) => {
    setBudgets(newBudgets);
    safeAction(async () => saveBudgetsToCloud(newBudgets));
  };

  const handleSaveCategories = (newCats: CategoryItem[]) => {
    setCategories(newCats);
    safeAction(async () => saveCategoriesToCloud(newCats));
  };

  const handleSaveMembers = (newMembers: Member[]) => {
    setMembers(newMembers);
    safeAction(async () => saveMembersToCloud(newMembers));
    const me = newMembers.find(m => m.id === currentUser?.id);
    if (me) setCurrentUser(me);
  };

  const handleMigrate = async () => {
    if (!currentUser) return;
    if (!confirm("确定要上传本地旧数据到云端吗？这将会合并数据。")) return;
    
    setIsMigrating(true);
    try {
        const count = await migrateLocalDataToCloud(currentUser);
        alert(`成功同步 ${count} 条记录到云端！`);
        setCanMigrate(false); // Hide button
        loadData(false); // Refresh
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
                        
                        {(errorMsg.includes('userId') || errorMsg.includes('column')) && (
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
        className="min-h-screen flex items-center justify-center p-4 bg-cover bg-center bg-fixed relative"
        style={{ backgroundImage: `url('${BACKGROUND_IMAGE_URL}')` }}
      >
        <div className="absolute inset-0 bg-black/20 backdrop-blur-[2px]"></div>
        
        {renderErrorBox()}

        <GlassCard className="w-full max-w-sm z-10 text-center py-12 px-8 bg-white/20 backdrop-blur-xl border-white/30 shadow-2xl relative">
          
          {!dbConfigured && (
              <div className="absolute -top-16 left-0 right-0 bg-yellow-100 text-yellow-800 p-2 rounded-lg text-xs mb-4 flex items-center justify-center gap-2 shadow-lg">
                  <AlertCircle size={16} />
                  <span>未配置数据库，数据仅存储在本地</span>
              </div>
          )}

          <h1 className="text-3xl font-bold text-gray-900 mb-8 drop-shadow-md tracking-wide">M.S家庭记账本</h1>
          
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

  // 2. Main App
  return (
    <div 
      className="min-h-screen bg-fixed bg-cover bg-center text-gray-800 font-sans"
      style={{ backgroundImage: `url('${BACKGROUND_IMAGE_URL}')` }}
    >
      <div className="absolute inset-0 bg-gray-100/40 backdrop-blur-sm fixed"></div>
      
      {renderErrorBox()}

      <div className="relative z-10 container mx-auto px-4 py-6 max-w-6xl">
        {/* Header */}
        <header className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
          <div className="flex items-center gap-3">
             <div className="bg-white/60 px-4 py-2 rounded-xl backdrop-blur-md shadow-sm border border-white/50 flex flex-col">
                <h1 className="text-xl font-bold text-gray-800 tracking-tight leading-none">
                  M.S家庭记账本
                </h1>
                <span className="text-[10px] text-gray-500 uppercase tracking-wider flex items-center gap-1">
                    Family Finance 
                    {dbConfigured ? (
                        <span className={`flex items-center gap-0.5 ml-1 ${errorMsg ? 'text-red-500' : 'text-green-600'}`} title={errorMsg || "云同步开启"}>
                           <Database size={10} /> 
                           {errorMsg ? 'Error' : 'Cloud'}
                           {isSyncing && <RefreshCw size={8} className="animate-spin ml-1"/>}
                        </span>
                    ) : (
                        <span className="text-gray-400 ml-1">Local</span>
                    )}
                </span>
             </div>

             {/* Migration Button */}
             {canMigrate && !errorMsg && (
                 <button 
                    onClick={handleMigrate}
                    disabled={isMigrating}
                    className="flex items-center gap-2 bg-indigo-600 text-white px-3 py-2 rounded-xl text-xs font-bold shadow-lg hover:bg-indigo-700 animate-pulse"
                 >
                    <UploadCloud size={14} />
                    {isMigrating ? '上传中...' : '上传本地旧数据'}
                 </button>
             )}
          </div>
          
          <div className="flex flex-wrap justify-center items-center gap-3 bg-white/40 p-1.5 rounded-2xl backdrop-blur-md shadow-sm border border-white/50">
            {/* User Profile Badge */}
            <div className="flex items-center gap-2 px-3 py-1.5 bg-white/50 rounded-xl mr-2">
               <div className="w-6 h-6 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 text-white flex items-center justify-center text-xs font-bold">
                 {currentUser.name[0]}
               </div>
               <span className="text-sm font-medium text-gray-700">{currentUser.name}</span>
            </div>

            <div className="h-6 w-px bg-gray-400/30"></div>

            {/* Date Filter */}
            <input 
              type={viewMode === 'month' ? "month" : "number"}
              value={currentDateStr}
              min={viewMode === 'year' ? "2000" : undefined}
              max={viewMode === 'year' ? "2099" : undefined}
              onChange={(e) => setCurrentDateStr(e.target.value)}
              className="bg-transparent border-none outline-none text-gray-700 font-medium px-2 cursor-pointer w-32 text-center"
            />

            {/* View Mode Toggle */}
            <button 
               onClick={() => {
                 setViewMode(prev => prev === 'month' ? 'year' : 'month');
                 if (viewMode === 'month') setCurrentDateStr(currentDateStr.split('-')[0]); 
                 else setCurrentDateStr(new Date().toISOString().slice(0, 7));
               }}
               className="text-xs bg-white/50 hover:bg-white px-2 py-1 rounded-lg transition-colors border border-gray-200"
            >
              {viewMode === 'month' ? '按月' : '按年'}
            </button>

            {/* Settings */}
            {currentUser.name === '主人' && (
              <>
                <div className="h-6 w-px bg-gray-400/30"></div>
                <button 
                  onClick={() => setShowSettings(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-gray-600 hover:text-indigo-600 hover:bg-white/50 rounded-lg transition-all"
                >
                  <Settings size={18} />
                  <span className="text-sm font-medium">设置</span>
                </button>
              </>
            )}

            <div className="h-6 w-px bg-gray-400/30"></div>

            <button 
              onClick={handleLogout}
              className="p-2 text-gray-600 hover:text-red-600 hover:bg-white/50 rounded-lg transition-all"
            >
              <LogOut size={20} />
            </button>
          </div>
        </header>

        {/* Dashboard Stats */}
        <Dashboard 
          transactions={transactions} 
          budgets={budgets} 
          currentDateStr={currentDateStr} 
          viewMode={viewMode}
          members={members}
          selectedMemberId={filterMemberId}
        />

        {/* Transactions List */}
        <div className="grid grid-cols-1 lg:grid-cols-1 gap-6 pb-20">
            <TransactionList 
              transactions={transactions.filter(t => {
                 // Match date
                 const dateMatch = viewMode === 'month' 
                   ? t.date.startsWith(currentDateStr) 
                   : t.date.startsWith(currentDateStr);
                 // Match member
                 const memberMatch = filterMemberId === 'all' || t.userId === filterMemberId;
                 return dateMatch && memberMatch;
              })} 
              onDelete={handleDeleteTransaction}
              onEdit={handleEditTransaction}
              canEdit={true}
            />
        </div>

        {/* Floating Add Button */}
        <button
          onClick={() => {
              setEditingTransaction(null);
              setShowAddForm(true);
          }}
          className="fixed bottom-8 right-8 w-16 h-16 bg-indigo-600 text-white rounded-full shadow-lg shadow-indigo-600/40 flex items-center justify-center hover:bg-indigo-700 hover:scale-110 transition-all duration-300 z-40 group"
        >
          <Plus size={32} />
          <span className="absolute -top-10 scale-0 group-hover:scale-100 transition-transform bg-gray-800 text-white text-xs px-2 py-1 rounded shadow-sm whitespace-nowrap">
            记一笔
          </span>
        </button>

        {/* Modals */}
        {showAddForm && (
          <TransactionForm 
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
            members={members}
            onSaveBudgets={handleSaveBudgets}
            onSaveCategories={handleSaveCategories}
            onSaveMembers={handleSaveMembers}
            onImportTransactions={handleImportTransactions}
            onClose={() => setShowSettings(false)}
          />
        )}
      </div>
    </div>
  );
};

export default App;