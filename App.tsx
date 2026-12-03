import React, { Suspense, lazy, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Member, Transaction, Budget, CategoryItem, TransactionType } from './types';
import { BillReviewItem } from './billImportTypes';
import { billItemToTransaction, isFriendPay, recordedBillIds } from './services/billImportReview';
import { readBillSessions } from './services/billImportSession';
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
import { TransactionList, formatDisplayUserName, getCategoryIcon } from './components/TransactionList';
import { Dashboard, FOCUS_CATEGORIES } from './components/Dashboard';
import { SettingsPanel } from './components/SettingsPanel';
import {
  LogOut, Plus, Settings, AlertCircle, UploadCloud, BookOpen, BarChart3,
  Pencil, ScanLine, FileUp, Home, List, Mail, Inbox, ChevronLeft, ChevronRight,
  ChevronDown, X, Trash2
} from 'lucide-react';
import './ledger.css';
import { INITIAL_CATEGORIES, DEFAULT_BUDGETS } from './constants';

const BillImport = lazy(() => import('./components/BillImport').then(module => ({ default: module.BillImport })));

const HOST_IDENTITY = '鸿酱';
const isHostMember = (name?: string) => name === HOST_IDENTITY || name === '主人';
const formatMemberName = (name: string) => (name === '主人' ? HOST_IDENTITY : name);
const BUDGET_ORDER_KEY = 'family-finance-budget-order';

type MainTab = 'overview' | 'ledger' | 'budgets' | 'analysis';

const WASHI_TONES: Record<string, { bg: string; border: string; bar: string }> = {
  '日常饮食': { bg: '#fdf5e9', border: '#efe0c8', bar: '#c85a32' },
  '体育运动': { bg: '#eff6f0', border: '#d8e8db', bar: '#4a7c59' },
  '生活娱乐': { bg: '#fbf1eb', border: '#efd9cc', bar: '#c85a32' },
  '生活杂物': { bg: '#f4f0e7', border: '#e3dccd', bar: '#8b6f4e' },
  '服装': { bg: '#f9f1f0', border: '#ead9d7', bar: '#a95550' },
};

function getOrderedBudgets(budgets: Budget[]) {
  try {
    const names: string[] = JSON.parse(localStorage.getItem(BUDGET_ORDER_KEY) ?? '[]');
    if (!Array.isArray(names)) return budgets;
    const rank = new Map(names.map((name, index) => [name, index]));
    return [...budgets].sort((a, b) => (rank.get(a.category) ?? Infinity) - (rank.get(b.category) ?? Infinity));
  } catch {
    return budgets;
  }
}

function getYearTimePercent(yearStr: string) {
  const year = Number(yearStr);
  const now = new Date();
  const currentYear = now.getFullYear();
  if (!Number.isFinite(year) || year === currentYear) {
    const start = Date.UTC(currentYear, 0, 1);
    const end = Date.UTC(currentYear + 1, 0, 1);
    const today = Date.UTC(currentYear, now.getMonth(), now.getDate() + 1);
    return Math.min(100, Math.max(1, Math.round(((today - start) / (end - start)) * 100)));
  }
  return year < currentYear ? 100 : 0;
}

const App: React.FC = () => {
  // Global Data
  const [members, setMembers] = useState<Member[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const transactionsRef = useRef<Transaction[]>([]);
  transactionsRef.current = transactions;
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
  const [selectedIdentity, setSelectedIdentity] = useState<string>(HOST_IDENTITY);

  // Navigation & Sheets
  const [activeTab, setActiveTab] = useState<MainTab>('overview');
  const [showPlusSheet, setShowPlusSheet] = useState(false);
  const [showMemberSheet, setShowMemberSheet] = useState(false);
  const [quickTxAction, setQuickTxAction] = useState<Transaction | null>(null);

  // Modals
  const [showAddForm, setShowAddForm] = useState(false);
  const [showBillImport, setShowBillImport] = useState(false);
  const [billImportMode, setBillImportMode] = useState<'pending' | 'upload'>('pending');
  const [pendingBillCount, setPendingBillCount] = useState(0);
  const billImportSync = useRef({ open: false, refreshNeeded: false });
  const [entryMode, setEntryMode] = useState<'manual' | 'image'>('manual');
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  // Period & Filters
  const [currentDateStr, setCurrentDateStr] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  const [ledgerType, setLedgerType] = useState<'expense' | 'income' | 'all'>('expense');
  const [filterMemberId, setFilterMemberId] = useState('all');
  const [analysisCategory, setAnalysisCategory] = useState('');
  const [analysisTag, setAnalysisTag] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Budgets Tab State
  const [budgetSort, setBudgetSort] = useState<'alert' | 'custom' | 'tenseOnly'>('alert');
  const [expandedBudget, setExpandedBudget] = useState<string | null>(null);
  const [budgetOrderVersion, setBudgetOrderVersion] = useState(0);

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

      if (isSupabaseConfigured() && data.transactions.length === 0 && hasLocalData()) {
        setCanMigrate(true);
      } else {
        setCanMigrate(false);
      }

      return data;
    } catch (err: any) {
      console.error('Load Data Failed:', err);
      let msg = err.message || '无法连接到云端数据库';

      if (msg.includes('userId') || msg.includes('column')) {
        msg = "数据库表结构过时，缺少 'userId' 字段。";
      }

      setErrorMsg(msg);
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

  const refreshPendingBillsCount = useCallback(async (memberId: string, txs: Transaction[]) => {
    try {
      const batches = await readBillSessions(memberId);
      const recorded = recordedBillIds(txs);
      let count = 0;
      for (const batch of batches) {
        for (const item of batch.items) {
          if (
            item.decision === 'pending'
            && !recorded.has(item.id)
            && !(item.mergedItems?.length && item.mergedItems.every(sub => recorded.has(sub.id)))
            && !isFriendPay(item)
          ) {
            count += 1;
          }
        }
      }
      setPendingBillCount(count);
    } catch {
      setPendingBillCount(0);
    }
  }, []);

  // Initialization & Realtime Subscription
  useEffect(() => {
    setDbConfigured(isSupabaseConfigured());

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

  useEffect(() => {
    if (!currentUser) {
      setPendingBillCount(0);
      return;
    }
    void refreshPendingBillsCount(currentUser.id, transactions);
  }, [currentUser, transactions, refreshPendingBillsCount]);

  // --- Actions ---

  const resolveOrInitMember = async (identityName: string) => {
    const findMember = (list: Member[]) => identityName === HOST_IDENTITY
      ? list.find(m => isHostMember(m.name))
      : list.find(m => m.name === identityName);
    let targetMember = findMember(members);

    if (!targetMember) {
      const hostUser: Member = { id: uuidv4(), name: HOST_IDENTITY, role: 'admin' };
      const rongUser: Member = { id: uuidv4(), name: '荣荣', role: 'admin' };

      const newMembers = [...members];
      let added = false;

      if (!newMembers.some(m => isHostMember(m.name))) { newMembers.push(hostUser); added = true; }
      if (!newMembers.some(m => m.name === '荣荣')) { newMembers.push(rongUser); added = true; }

      if (added) {
        setMembers(newMembers);
        await saveMembersToCloud(newMembers);
      }
      targetMember = findMember(newMembers);
    }

    if (targetMember) {
      loginUser(targetMember);
    }
  };

  const handleEnterLedger = async () => {
    await resolveOrInitMember(selectedIdentity);
  };

  const loginUser = (member: Member) => {
    setCurrentUser(member);
    saveLastUserId(member.id);
  };

  const handleLogout = () => {
    setShowMemberSheet(false);
    setCurrentUser(null);
    saveLastUserId(null);
  };

  const safeAction = async (action: () => Promise<void>) => {
    try {
      await action();
      setErrorMsg(null);
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message);
      throw err;
    }
  };

  const handleSaveTransaction = async (formData: Omit<Transaction, 'id' | 'userId' | 'userName'>) => {
    if (!currentUser) throw new Error('请选择身份后再记账。');

    if (editingTransaction) {
      const updatedTx: Transaction = {
        ...editingTransaction,
        ...formData,
      };
      await safeAction(() => updateTransactionInCloud(updatedTx));
      setTransactions(prev => prev.map(t => t.id === updatedTx.id ? updatedTx : t));
      setEditingTransaction(null);
    } else {
      const tx: Transaction = {
        ...formData,
        id: uuidv4(),
        userId: currentUser.id,
        userName: currentUser.name,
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
    transactionsRef.current = [result.transaction, ...transactionsRef.current.filter(transaction => transaction.id !== result.transaction.id)];
    setTransactions(transactionsRef.current);
    return result;
  };

  const handleUndoBillItem = async (item: BillReviewItem) => {
    if (!currentUser) throw new Error('请选择身份后再记账。');
    const removed = await undoImportedTransactionFromLedger(billItemToTransaction(item, currentUser));
    if (removed) {
      transactionsRef.current = transactionsRef.current.filter(transaction => transaction.id !== item.id);
      setTransactions(transactionsRef.current);
    }
    return removed;
  };

  const openBillImport = (mode: 'pending' | 'upload') => {
    setShowPlusSheet(false);
    setBillImportMode(mode);
    billImportSync.current.open = true;
    setShowBillImport(true);
  };

  const closeBillImport = () => {
    const { refreshNeeded } = billImportSync.current;
    billImportSync.current = { open: false, refreshNeeded: false };
    setShowBillImport(false);
    if (refreshNeeded) void loadData(true);
    if (currentUser) void refreshPendingBillsCount(currentUser.id, transactions);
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
      userName: currentUser.name,
    }));

    const updated = [...newTransactions, ...transactions];
    setTransactions(updated);
    safeAction(async () => importTransactionsToCloud(newTransactions));
  };

  const handleDeleteTransaction = (id: string) => {
    if (confirm('确定要删除这条记录吗？')) {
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
    if (!confirm('确定要上传本地旧数据到云端吗？这将会合并数据。')) return;

    setIsMigrating(true);
    try {
      const count = await migrateLocalDataToCloud(currentUser);
      alert(`成功同步 ${count} 条记录到云端！`);
      setCanMigrate(false);
      loadData(false);
    } catch (e: any) {
      alert('同步失败: ' + e.message);
      setErrorMsg(e.message);
    } finally {
      setIsMigrating(false);
    }
  };

  const startEntry = (mode: 'manual' | 'image') => {
    setShowPlusSheet(false);
    setEntryMode(mode);
    setEditingTransaction(null);
    setShowAddForm(true);
  };

  const drillToLedger = ({ category = '', type = 'expense' as const, yearMode = false } = {}) => {
    setAnalysisCategory(category);
    setAnalysisTag('');
    setFilterMemberId('all');
    setLedgerSearch('');
    setLedgerType(type);
    if (yearMode) {
      setCurrentDateStr(currentDateStr.slice(0, 4));
      setViewMode('year');
    }
    setActiveTab('ledger');
  };

  const year = currentDateStr.slice(0, 4);
  const stepPeriod = (delta: -1 | 1) => {
    if (viewMode === 'year') {
      const nextYear = Math.min(2099, Math.max(2000, Number(year || new Date().getFullYear()) + delta));
      setCurrentDateStr(String(nextYear));
      return;
    }
    const [y, m] = currentDateStr.split('-').map(Number);
    const next = new Date(Date.UTC(y || new Date().getFullYear(), (m || 1) - 1 + delta, 1));
    setCurrentDateStr(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const togglePeriodMode = () => {
    if (viewMode === 'month') {
      setCurrentDateStr(year || String(new Date().getFullYear()));
      setViewMode('year');
    } else {
      const nowMonth = new Date().toISOString().slice(5, 7);
      setCurrentDateStr(/^\d{4}$/.test(year) ? `${year}-${nowMonth}` : new Date().toISOString().slice(0, 7));
      setViewMode('month');
    }
  };

  const budgetRows = useMemo(() => {
    void budgetOrderVersion;
    const ordered = getOrderedBudgets(budgets);
    const annualExpenses = transactions.filter(t => t.type === 'expense' && t.date.startsWith(year));
    return ordered.map(b => {
      const spent = annualExpenses.filter(t => t.category === b.category).reduce((sum, t) => sum + t.amount, 0);
      const pct = b.limit > 0 ? Math.round((spent / b.limit) * 100) : 0;
      return {
        ...b,
        spent,
        pct,
        remaining: b.limit - spent,
        yearCount: annualExpenses.filter(t => t.category === b.category).length,
      };
    });
  }, [budgets, transactions, year, budgetOrderVersion]);

  // --- Render Logic ---

  if (isLoading) {
    return (
      <div className="ledger-shell min-h-screen flex flex-col items-center justify-center gap-4">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2" style={{ borderColor: 'var(--forest)' }} />
        <p style={{ color: 'var(--muted)' }}>正在同步账本数据…</p>
      </div>
    );
  }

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
                <button type="button" onClick={() => setErrorMsg(null)} className="text-sm text-red-600 hover:text-red-800 underline">关闭提示</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  );

  // 1. Couple Journal Login Screen
  if (!currentUser) {
    return (
      <div className="ledger-shell ledger-login">
        {renderErrorBox()}

        <div className="ledger-login-card">
          {!dbConfigured && (
            <div className="ledger-login-notice">
              <AlertCircle size={14} />
              <span>未配置数据库 · 数据仅存储在本地</span>
            </div>
          )}

          <div>
            <div className="ledger-login-emblem">
              <BookOpen size={24} aria-hidden="true" />
            </div>
            <h1 className="ledger-serif text-2xl">M.S 家庭记账本</h1>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>选择你的身份，开启共同记账</p>
          </div>

          <div className="ledger-login-grid" role="group" aria-label="选择身份">
            {[HOST_IDENTITY, '荣荣'].map((name, idx) => {
              const active = selectedIdentity === name;
              const accent = idx === 0 ? 'var(--terracotta)' : 'var(--sage)';
              const softBg = idx === 0 ? 'var(--terracotta-soft)' : 'var(--sage-soft)';
              return (
                <button
                  key={name}
                  type="button"
                  className="ledger-id-card"
                  aria-pressed={active}
                  onClick={() => setSelectedIdentity(name)}
                  style={{
                    borderColor: active ? accent : 'var(--rule)',
                    background: active ? softBg : 'var(--sheet)',
                  }}
                >
                  <span className="ledger-id-avatar" style={{ background: accent }}>{name[0]}</span>
                  <b className="text-base">{name}</b>
                </button>
              );
            })}
          </div>

          <button type="button" className="j-btn-pri w-full" onClick={handleEnterLedger}>
            以「{selectedIdentity}」身份进入账本
          </button>
        </div>
      </div>
    );
  }

  // Period filtering
  const visible = viewMode === 'month'
    ? transactions.filter(t => t.date.startsWith(currentDateStr))
    : transactions.filter(t => t.date.startsWith(year));
  const visibleExpenses = visible.filter(t => t.type === 'expense');
  const total = (type: TransactionType) => visible.filter(t => t.type === type).reduce((sum, t) => sum + t.amount, 0);
  const income = total('income');
  const expense = total('expense');

  const budgetLimit = budgetRows.reduce((sum, b) => sum + b.limit, 0);
  const budgetSpent = budgetRows.reduce((sum, b) => sum + b.spent, 0);
  const budgetPercent = budgetLimit > 0 ? Math.round((budgetSpent / budgetLimit) * 100) : 0;
  const yearTimePct = getYearTimePercent(year);
  const paceHealthy = budgetPercent <= yearTimePct;

  const money = (value: number) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(value);
  const moneyInt = (value: number) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 }).format(value);

  const monthFactor = viewMode === 'year' ? 12 : 1;
  const focusList = FOCUS_CATEGORIES.map(category => {
    const spent = visibleExpenses.filter(t => t.category === category).reduce((sum, t) => sum + t.amount, 0);
    const budget = budgets.find(b => b.category === category);
    const refLimit = budget ? Math.round((budget.limit / 12) * monthFactor) : 0;
    const pct = refLimit > 0 ? Math.round((spent / refLimit) * 100) : 0;
    return { category, spent, refLimit, pct };
  });
  const [topFocus, ...gridFocus] = focusList;
  const focusTotal = focusList.reduce((sum, item) => sum + item.spent, 0);
  const topOverBudget = budgetRows.filter(b => b.spent > b.limit).sort((a, b) => b.pct - a.pct)[0];
  const recentRows = [...visible].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);

  const displayedBudgets = budgetSort === 'alert'
    ? [...budgetRows].sort((a, b) => b.pct - a.pct)
    : budgetSort === 'tenseOnly'
      ? budgetRows.filter(b => b.pct >= 75).sort((a, b) => b.pct - a.pct)
      : budgetRows;

  const categoryOptions = [...new Set([...categories.map(c => c.name), ...transactions.map(t => t.category)])]
    .filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const tagOptions = [...new Set([
    ...categories.filter(c => !analysisCategory || c.name === analysisCategory).flatMap(c => c.subTags ?? []),
    ...transactions.filter(t => !analysisCategory || t.category === analysisCategory).flatMap(t => t.tags ?? []),
  ])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-CN'));

  const monthNum = Number(currentDateStr.slice(5, 7));
  const monthHeading = viewMode === 'year' ? `${year}年` : `${Number.isFinite(monthNum) && monthNum > 0 ? monthNum : new Date().getMonth() + 1}月`;
  const periodLabel = viewMode === 'year' ? `${year}全年明细` : `${monthHeading}明细`;
  const activeIsHost = isHostMember(currentUser.name);

  const nowYear = new Date().getFullYear();
  const txYears = transactions
    .map(t => Number(t.date.slice(0, 4)))
    .filter(y => Number.isInteger(y) && y >= 2000 && y <= 2099);
  const minYear = Math.min(nowYear - 5, ...txYears);
  const maxYear = Math.max(nowYear + 1, ...txYears);
  const yearSet = new Set<number>();
  for (let y = minYear; y <= maxYear; y++) yearSet.add(y);
  const activeYearNum = Number(year);
  if (Number.isInteger(activeYearNum) && activeYearNum >= 2000 && activeYearNum <= 2099) yearSet.add(activeYearNum);
  const yearOptions = [...yearSet].sort((a, b) => b - a);

  const renderWashiCard = (item: typeof focusList[number], isWide: boolean) => {
    const tone = WASHI_TONES[item.category] ?? { bg: '#f6f2ea', border: '#e5ddd0', bar: '#4a7c59' };
    const isOver = item.refLimit > 0 && item.spent > item.refLimit;
    const barColor = isOver ? 'var(--crimson)' : tone.bar;
    const share = expense > 0 ? Math.round((item.spent / expense) * 100) : 0;
    const refLabel = viewMode === 'month' ? '月均参考' : '年度预算';
    return (
      <button
        key={item.category}
        type="button"
        className={`washi-note ${isWide ? 'washi-wide' : ''}`}
        style={{ background: tone.bg, borderColor: tone.border }}
        onClick={() => drillToLedger({ category: item.category, type: 'expense' })}
      >
        <div className="washi-top">
          <span className="washi-name">
            <span style={{ color: tone.bar }}>{getCategoryIcon(item.category, 15)}</span>
            <span className="ledger-truncate">{item.category}</span>
          </span>
          {isWide
            ? <span className="washi-amt ledger-num">{money(item.spent)}</span>
            : <span style={{ fontSize: 11, color: 'var(--muted)' }}>{share}%</span>}
        </div>
        {!isWide && <div className="washi-amt ledger-num">{money(item.spent)}</div>}
        <div className="washi-line">
          <i style={{ width: `${item.refLimit ? Math.min(100, Math.max(item.spent > 0 ? 4 : 0, item.pct)) : 0}%`, background: barColor }} />
        </div>
        <div className="washi-foot">
          <span>{item.refLimit ? `${refLabel} ¥${item.refLimit}` : '未设参考'}</span>
          <span className="ledger-num" style={isOver ? { color: 'var(--crimson)', fontWeight: 700 } : undefined}>
            {item.refLimit ? `${item.pct}%` : ''}
          </span>
        </div>
      </button>
    );
  };

  return (
    <div className="ledger-shell">
      {renderErrorBox()}

      <main className="ledger-main">
        {/* Magazine De-boxed Header */}
        <header className="mag-header">
          <div className="mag-date">
            <label className="mag-period-picker" title="点按选择月份或年份">
              <span className="mag-month">{monthHeading}</span>
              {viewMode === 'month' ? (
                <input
                  className="mag-period-input"
                  aria-label="选择月份"
                  type="month"
                  value={currentDateStr}
                  onChange={e => {
                    if (/^\d{4}-\d{2}$/.test(e.target.value)) setCurrentDateStr(e.target.value);
                  }}
                />
              ) : (
                <select
                  className="mag-period-input"
                  aria-label="选择年份"
                  value={year}
                  onChange={e => {
                    if (/^\d{4}$/.test(e.target.value)) setCurrentDateStr(e.target.value);
                  }}
                >
                  {yearOptions.map(y => (
                    <option key={y} value={String(y)}>{y}年</option>
                  ))}
                </select>
              )}
            </label>
            <button type="button" className="mag-year-btn" onClick={togglePeriodMode} title="切换月/年统计周期">
              {viewMode === 'year' ? '切月' : `${year} · 切年`}
              <ChevronDown size={13} />
            </button>
            <span className="mag-arrows">
              <button type="button" className="mag-arrow-btn" aria-label={viewMode === 'month' ? '上一月' : '上一年'} onClick={() => stepPeriod(-1)}>
                <ChevronLeft size={15} />
              </button>
              <button type="button" className="mag-arrow-btn" aria-label={viewMode === 'month' ? '下一月' : '下一年'} onClick={() => stepPeriod(1)}>
                <ChevronRight size={15} />
              </button>
            </span>
          </div>

          <div className="mag-right">
            <span className="mag-sync" data-error={!!errorMsg || undefined}>
              <i className="mag-sync-dot" />
              {errorMsg ? '同步异常' : isSyncing ? '同步中' : dbConfigured ? '云同步' : '本地'}
            </span>
            <button type="button" className="mag-couple-btn" onClick={() => setShowMemberSheet(true)} aria-label="切换家庭成员或退出">
              <span className="mag-avatars" aria-hidden="true">
                <span className={`mag-av ${activeIsHost ? '' : 'dim'}`} style={{ background: 'var(--terracotta)' }}>鸿</span>
                <span className={`mag-av ${!activeIsHost ? '' : 'dim'}`} style={{ background: 'var(--sage)' }}>荣</span>
              </span>
              <span>{formatMemberName(currentUser.name)}</span>
            </button>
            {activeIsHost && (
              <button type="button" className="mag-gear-btn" onClick={() => setShowSettings(true)} aria-label="账本设置">
                <Settings size={17} />
              </button>
            )}
          </div>
        </header>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <>
            <section className="hero-cover" aria-label="家庭消费封面">
              <div className="hero-cover-top">
                <span className="hero-cover-label">{viewMode === 'month' ? `${monthHeading}` : `${year}年`}共同支出</span>
                <button type="button" className="hero-pace-chip" onClick={() => setActiveTab('budgets')}>
                  {budgetLimit > 0 ? `年度预算 ${budgetPercent}% · ${paceHealthy ? '节奏充裕' : '偏快'}` : '设置年度预算'}
                </button>
              </div>
              <div className="hero-cover-amt ledger-num">{money(expense)}</div>
              <div className="hero-cover-foot">
                <div>
                  <span>收入<b className="ledger-num">+{moneyInt(income)}</b></span>
                  <span style={{ marginLeft: 12 }}>结余<b className="ledger-num">{moneyInt(income - expense)}</b></span>
                </div>
                <button type="button" className="hero-cover-link" onClick={() => setActiveTab('budgets')}>
                  全部预算 <ChevronRight size={14} />
                </button>
              </div>
            </section>

            {canMigrate && !errorMsg && (
              <button type="button" className="ledger-migrate-bar" disabled={isMigrating} onClick={handleMigrate}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <UploadCloud size={16} />
                  {isMigrating ? '正在上传本地旧数据…' : '检测到本地旧数据，点击同步到云端'}
                </span>
                <ChevronRight size={14} />
              </button>
            )}

            {pendingBillCount > 0 && (
              <button type="button" className="bookmark-bar" onClick={() => openBillImport('pending')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <span style={{ color: 'var(--terracotta)', display: 'inline-flex' }}><Inbox size={15} /></span>
                  <span><b>待审账单</b> · 还有 {pendingBillCount} 笔待核对</span>
                </span>
                <span style={{ color: 'var(--terracotta)', fontWeight: 700, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  去核对 <ChevronRight size={13} />
                </span>
              </button>
            )}

            <div className="sec-head">
              <h2>{viewMode === 'month' ? '本月' : '本年'}重点生活消费</h2>
              <button type="button" className="sec-link" onClick={() => setActiveTab('analysis')}>
                合计 <span className="ledger-num">{money(focusTotal)}</span> <ChevronRight size={13} />
              </button>
            </div>

            <div className="washi-grid" aria-label="每月重点共同消费">
              {renderWashiCard(topFocus, true)}
              {gridFocus.map(item => renderWashiCard(item, false))}
            </div>

            {topOverBudget && (
              <button type="button" className="over-strip" onClick={() => setActiveTab('budgets')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <AlertCircle size={14} />
                  <span>预算提醒：<b>{topOverBudget.category}</b> 已超支 ¥{Math.round(topOverBudget.spent - topOverBudget.limit)}</span>
                </span>
                <span style={{ fontWeight: 700, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  查看 <ChevronRight size={13} />
                </span>
              </button>
            )}

            <div className="sec-head" style={{ marginBottom: 4 }}>
              <h2>最近记录</h2>
              <button type="button" className="sec-link" onClick={() => setActiveTab('ledger')}>
                全部 {visible.length} 笔 <ChevronRight size={13} />
              </button>
            </div>

            {recentRows.length === 0 ? (
              <div style={{ borderTop: '1px dashed var(--rule)', padding: '18px 0', color: 'var(--muted)', fontSize: 13 }}>
                这个时段还没有收支记录，点击下方「＋」记一笔或导入账单。
              </div>
            ) : (
              <div className="paper-list">
                {recentRows.map(r => {
                  const title = r.bill_source_ids?.length ? r.description.split('\n', 1)[0] : r.description || r.category;
                  return (
                    <button key={r.id} type="button" className="paper-row" onClick={() => setQuickTxAction(r)}>
                      <span className="paper-ico" aria-hidden="true">{getCategoryIcon(r.category, 15)}</span>
                      <span style={{ minWidth: 0 }}>
                        <b className="ledger-truncate" style={{ display: 'block', fontSize: 13 }}>{title}</b>
                        <small style={{ color: 'var(--muted)', fontSize: 11 }}>
                          {r.date.slice(5)} · {r.category} · {formatDisplayUserName(r.userName)}
                        </small>
                      </span>
                      <b className="ledger-num" style={{ fontSize: 13, color: r.type === 'income' ? 'var(--sage)' : 'var(--ink)' }}>
                        {r.type === 'income' ? '+' : '−'}¥{r.amount.toFixed(2)}
                      </b>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* TAB 2: LEDGER / DETAILS */}
        {activeTab === 'ledger' && (
          <TransactionList
            transactions={visible}
            members={members}
            categories={categories}
            periodLabel={periodLabel}
            filterType={ledgerType}
            onFilterTypeChange={setLedgerType}
            filterMemberId={filterMemberId}
            onFilterMemberChange={setFilterMemberId}
            filterCategory={analysisCategory}
            onFilterCategoryChange={setAnalysisCategory}
            filterTag={analysisTag}
            onFilterTagChange={setAnalysisTag}
            searchQuery={ledgerSearch}
            onSearchQueryChange={setLedgerSearch}
            onClearFilters={() => {
              setFilterMemberId('all');
              setAnalysisCategory('');
              setAnalysisTag('');
              setLedgerSearch('');
            }}
            onDelete={handleDeleteTransaction}
            onEdit={handleEditTransaction}
            canEdit
          />
        )}

        {/* TAB 3: BUDGET ENVELOPES */}
        {activeTab === 'budgets' && (
          <section aria-label="年度预算">
            <div className="sec-head" style={{ marginBottom: 8, alignItems: 'center' }}>
              <div>
                <h2 style={{ fontSize: 19 }}>年度预算 ({budgetRows.length}项)</h2>
                <small style={{ color: 'var(--muted)', fontSize: 11 }}>点任意预算项查看本年流水</small>
              </div>
              {activeIsHost && (
                <button
                  type="button"
                  className="f-chip"
                  style={{ color: 'var(--terracotta)', fontWeight: 700 }}
                  onClick={() => setShowSettings(true)}
                >
                  调整预算
                </button>
              )}
            </div>

            <div className="env-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>全家年度总预算（竖线为全年进度 {yearTimePct}%）</span>
                <b className="ledger-num" style={{ fontSize: 14, whiteSpace: 'nowrap' }}>
                  {moneyInt(budgetSpent)} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>/ {moneyInt(budgetLimit)}</span>
                </b>
              </div>
              <div className="env-bar-wrap">
                <div
                  className="env-bar-fill"
                  style={{
                    width: `${Math.min(100, budgetPercent)}%`,
                    background: budgetPercent > 100 ? 'var(--crimson)' : budgetPercent > yearTimePct ? 'var(--amber)' : 'var(--sage)',
                  }}
                />
                <div className="env-pace-mark" style={{ left: `${yearTimePct}%` }} title={`全年已过 ${yearTimePct}%`} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
                <span>总已用 <b className="ledger-num" style={{ color: 'var(--ink)' }}>{budgetPercent}%</b></span>
                <span>时间刻度 {yearTimePct}% · {budgetSpent > budgetLimit ? `超支 ${moneyInt(budgetSpent - budgetLimit)}` : `剩 ${moneyInt(budgetLimit - budgetSpent)}`}</span>
              </div>
            </div>

            <div className="filter-chips" style={{ marginBottom: 10 }}>
              {([['alert', '预警优先'], ['custom', '我的排序'], ['tenseOnly', '只看 ≥75% 紧张项']] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="f-chip"
                  aria-pressed={budgetSort === key}
                  onClick={() => setBudgetSort(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {displayedBudgets.length === 0 ? (
              <div className="j-card" style={{ textAlign: 'center', color: 'var(--muted)', padding: '24px 14px' }}>
                {budgetRows.length === 0 ? '还没有设置年度预算，点击右上角「调整预算」添加。' : '当前没有达到 75% 的紧张预算项。'}
              </div>
            ) : (
              displayedBudgets.map(b => {
                const isOver = b.spent > b.limit;
                const color = isOver ? 'var(--crimson)' : b.pct >= 85 ? 'var(--amber)' : 'var(--sage)';
                const expanded = expandedBudget === b.category;
                return (
                  <div className="env-card" key={b.category}>
                    <button
                      type="button"
                      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 7, textAlign: 'left', width: '100%' }}
                      onClick={() => setExpandedBudget(expanded ? null : b.category)}
                    >
                      <div className="env-top">
                        <div className="env-left">
                          <b style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ color: 'var(--forest)', display: 'inline-flex' }}>{getCategoryIcon(b.category, 15)}</span>
                            <span>{b.category}</span>
                          </b>
                          {b.description && (
                            <small className="ledger-truncate" style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                              {b.description}
                            </small>
                          )}
                        </div>
                        <div className="env-right">
                          <b className="ledger-num" style={{ fontSize: 14, color: isOver ? 'var(--crimson)' : 'var(--ink)' }}>
                            {moneyInt(b.limit)}
                          </b>
                          <small style={{ display: 'block', fontSize: 11, color: isOver ? 'var(--crimson)' : 'var(--muted)' }}>
                            {isOver ? `超支 ¥${Math.round(b.spent - b.limit)}` : `剩 ¥${Math.round(b.remaining)}`}
                          </small>
                        </div>
                      </div>
                      <div className="env-bar-wrap">
                        <div className="env-bar-fill" style={{ width: `${Math.min(100, b.pct)}%`, background: color }} />
                        <div className="env-pace-mark" style={{ left: `${yearTimePct}%` }} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
                        <span>已用 {moneyInt(b.spent)}</span>
                        <span className="ledger-num" style={{ color, fontWeight: 700 }}>{b.pct}%</span>
                      </div>
                    </button>
                    {expanded && (
                      <div className="env-drawer">
                        <span style={{ color: 'var(--muted)' }}>{year}年已记 {b.yearCount} 笔「{b.category}」流水</span>
                        <button
                          type="button"
                          style={{ color: 'var(--terracotta)', fontWeight: 700, whiteSpace: 'nowrap' }}
                          onClick={() => drillToLedger({ category: b.category, type: 'expense', yearMode: true })}
                        >
                          查看本年明细 →
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* TAB 4: ANALYSIS */}
        {activeTab === 'analysis' && (
          <section aria-label="消费分析">
            <div className="sec-head" style={{ marginBottom: 8, alignItems: 'center' }}>
              <h2 style={{ fontSize: 19 }}>消费洞察</h2>
              <div className="seg-pill">
                <button type="button" aria-pressed={filterMemberId === 'all'} onClick={() => setFilterMemberId('all')}>全家</button>
                {members.map(member => (
                  <button
                    key={member.id}
                    type="button"
                    aria-pressed={filterMemberId === member.id}
                    onClick={() => setFilterMemberId(member.id)}
                  >
                    {formatMemberName(member.name)}
                  </button>
                ))}
              </div>
            </div>

            <div className="filter-chips" style={{ marginBottom: 10 }}>
              <select
                className="f-select"
                aria-label="按分类筛选分析"
                value={analysisCategory}
                onChange={e => { setAnalysisCategory(e.target.value); setAnalysisTag(''); }}
              >
                <option value="">全部分类</option>
                {categoryOptions.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
              {tagOptions.length > 0 && (
                <select
                  className="f-select"
                  aria-label="按标签筛选分析"
                  value={analysisTag}
                  onChange={e => setAnalysisTag(e.target.value)}
                >
                  <option value="">全部标签</option>
                  {tagOptions.map(tag => <option key={tag} value={tag}>#{tag}</option>)}
                </select>
              )}
              {(analysisCategory || analysisTag || filterMemberId !== 'all') && (
                <button
                  type="button"
                  className="f-chip"
                  style={{ color: 'var(--terracotta)', fontWeight: 700 }}
                  onClick={() => { setAnalysisCategory(''); setAnalysisTag(''); setFilterMemberId('all'); }}
                >
                  清除筛选
                </button>
              )}
            </div>

            <Dashboard
              transactions={transactions}
              budgets={budgets}
              currentDateStr={currentDateStr}
              viewMode={viewMode}
              members={members}
              selectedMemberId={filterMemberId}
              selectedCategory={analysisCategory}
              selectedTag={analysisTag}
              onSelectCategory={category => drillToLedger({ category, type: 'expense' })}
            />
          </section>
        )}

        {/* FLOATING 5-SLOT CAPSULE DOCK */}
        <div className="j-dock-wrap">
          <nav className="j-dock" aria-label="账本导航">
            <button type="button" aria-current={activeTab === 'overview' ? 'page' : undefined} onClick={() => setActiveTab('overview')}>
              <Home size={18} />总览
            </button>
            <button type="button" aria-current={activeTab === 'ledger' ? 'page' : undefined} onClick={() => setActiveTab('ledger')}>
              <List size={18} />明细
            </button>
            <button type="button" className="j-plus" onClick={() => setShowPlusSheet(true)} aria-label="记账或导入账单">
              <Plus size={22} />
            </button>
            <button type="button" aria-current={activeTab === 'budgets' ? 'page' : undefined} onClick={() => setActiveTab('budgets')}>
              <Mail size={18} />预算
            </button>
            <button type="button" aria-current={activeTab === 'analysis' ? 'page' : undefined} onClick={() => setActiveTab('analysis')}>
              <BarChart3 size={18} />分析
            </button>
          </nav>
        </div>

        {/* CENTER PLUS ACTION SHEET */}
        {showPlusSheet && (
          <div className="j-backdrop" role="dialog" aria-modal="true" aria-label="记一笔与账单" onClick={() => setShowPlusSheet(false)}>
            <div className="j-sheet" onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b className="ledger-serif" style={{ fontSize: 16 }}>记一笔与账单</b>
                <button type="button" style={{ color: 'var(--muted)', padding: 4 }} aria-label="关闭" onClick={() => setShowPlusSheet(false)}>
                  <X size={18} />
                </button>
              </div>
              <button type="button" className="sheet-opt featured" onClick={() => openBillImport('pending')}>
                <span className="sheet-ico"><Inbox size={18} /></span>
                <div style={{ flex: 1 }}>
                  <b style={{ display: 'block', fontSize: 14 }}>
                    待审账单{pendingBillCount > 0 ? `（剩 ${pendingBillCount} 笔）` : ''}
                  </b>
                  <small style={{ color: 'var(--muted)', fontSize: 12 }}>
                    {pendingBillCount > 0 ? '继续审核未完成的合并小票，支持跨设备续审' : '查看本机或云端待审核账单批次'}
                  </small>
                </div>
                <span style={{ color: 'var(--terracotta)' }}><ChevronRight size={17} /></span>
              </button>
              <button type="button" className="sheet-opt" onClick={() => openBillImport('upload')}>
                <span className="sheet-ico" style={{ color: 'var(--forest)' }}><FileUp size={18} /></span>
                <div style={{ flex: 1 }}>
                  <b style={{ display: 'block', fontSize: 14 }}>导入新账单</b>
                  <small style={{ color: 'var(--muted)', fontSize: 12 }}>选择新的微信 XLSX、支付宝 ZIP/CSV 或银行卡账单</small>
                </div>
                <span style={{ color: 'var(--muted)' }}><ChevronRight size={17} /></span>
              </button>
              <button type="button" className="sheet-opt" onClick={() => startEntry('manual')}>
                <span className="sheet-ico" style={{ color: 'var(--forest)' }}><Pencil size={18} /></span>
                <div>
                  <b style={{ display: 'block', fontSize: 14 }}>手动记一笔</b>
                  <small style={{ color: 'var(--muted)', fontSize: 12 }}>以「{formatMemberName(currentUser.name)}」身份新增一条收入或支出</small>
                </div>
              </button>
              <button type="button" className="sheet-opt" onClick={() => startEntry('image')}>
                <span className="sheet-ico" style={{ color: 'var(--forest)' }}><ScanLine size={18} /></span>
                <div>
                  <b style={{ display: 'block', fontSize: 14 }}>识别账单截图（OCR）</b>
                  <small style={{ color: 'var(--muted)', fontSize: 12 }}>自动提取金额、商户并匹配分类与子标签</small>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* MEMBER SWITCHER SHEET */}
        {showMemberSheet && (
          <div className="j-backdrop" role="dialog" aria-modal="true" aria-label="切换记账成员" onClick={() => setShowMemberSheet(false)}>
            <div className="j-sheet" onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b className="ledger-serif" style={{ fontSize: 16 }}>切换当前记账成员</b>
                <button type="button" style={{ color: 'var(--muted)', padding: 4 }} aria-label="关闭" onClick={() => setShowMemberSheet(false)}>
                  <X size={18} />
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {[HOST_IDENTITY, '荣荣'].map((name, idx) => {
                  const active = (idx === 0 && activeIsHost) || (idx === 1 && !activeIsHost);
                  const borderColor = idx === 0 ? 'var(--terracotta)' : 'var(--sage)';
                  return (
                    <button
                      key={name}
                      type="button"
                      className="j-btn-sec"
                      style={{ borderWidth: 2, borderColor: active ? borderColor : 'var(--rule)' }}
                      onClick={() => { setShowMemberSheet(false); void resolveOrInitMember(name); }}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              <button type="button" className="j-btn-sec" onClick={handleLogout}>
                <LogOut size={15} /> 退出返回登录页
              </button>
            </div>
          </div>
        )}

        {/* QUICK TRANSACTION ACTION SHEET (FROM OVERVIEW RECENT ROWS) */}
        {quickTxAction && (
          <div className="j-backdrop" role="dialog" aria-modal="true" aria-label="账目详情与操作" onClick={() => setQuickTxAction(null)}>
            <div className="j-sheet" onClick={e => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <b style={{ fontSize: 15 }}>账目详情与操作</b>
                <button type="button" style={{ color: 'var(--muted)', padding: 4 }} aria-label="关闭" onClick={() => setQuickTxAction(null)}>
                  <X size={18} />
                </button>
              </div>
              <div className="j-card" style={{ margin: 0 }}>
                <div className="ledger-num ledger-serif" style={{ fontSize: 26 }}>
                  {quickTxAction.type === 'income' ? '+' : '−'}{money(quickTxAction.amount)}
                </div>
                <b style={{ display: 'block', marginTop: 4 }}>
                  {quickTxAction.bill_source_ids?.length ? quickTxAction.description.split('\n', 1)[0] : quickTxAction.description || quickTxAction.category}
                </b>
                <small style={{ display: 'block', color: 'var(--muted)', fontSize: 12, marginTop: 3 }}>
                  {quickTxAction.date} · 记录人：{formatDisplayUserName(quickTxAction.userName)} · {quickTxAction.category}{' '}
                  {(quickTxAction.tags ?? []).map(tag => `#${tag}`).join(' ')}
                </small>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  className="j-btn-sec"
                  style={{ color: 'var(--crimson)' }}
                  onClick={() => {
                    const id = quickTxAction.id;
                    setQuickTxAction(null);
                    handleDeleteTransaction(id);
                  }}
                >
                  <Trash2 size={15} /> 删除这笔
                </button>
                <button
                  type="button"
                  className="j-btn-pri"
                  onClick={() => {
                    const target = quickTxAction;
                    setQuickTxAction(null);
                    handleEditTransaction(target);
                  }}
                >
                  <Pencil size={15} /> 编辑账目
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modals */}
        {showBillImport && (
          <Suspense fallback={<div className="ledger-import-loading" role="status">正在打开账单导入…</div>}>
            <BillImport
              key={`${currentUser.id}:${billImportMode}`}
              memberId={currentUser.id}
              initialMode={billImportMode}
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
              onPendingChange={() => { if (currentUser) void refreshPendingBillsCount(currentUser.id, transactionsRef.current); }}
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
            onClose={() => { setShowSettings(false); setBudgetOrderVersion(v => v + 1); }}
          />
        )}
      </main>
    </div>
  );
};

export default App;
