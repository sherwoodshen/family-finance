import React, { useMemo, useState } from 'react';
import { CategoryItem, Member, Transaction } from '../types';
import {
  Trash2, ShoppingCart, Coffee, Home, Bus, HeartPulse, GraduationCap,
  Gamepad2, Briefcase, PlusCircle, HelpCircle,
  Shirt, Utensils, Plane, Gem, ShoppingBasket, Sparkles, Dumbbell,
  Package, Car, Zap, Smartphone, Scissors, Gift, Calendar, Pencil, Wallet, X
} from 'lucide-react';

export const formatDisplayUserName = (name?: string) => (name === '主人' ? '鸿酱' : (name ?? ''));
const isHostName = (name?: string) => name === '鸿酱' || name === '主人';

export const getCategoryIcon = (category: string, size = 16) => {
  if (category === '服装') return <Shirt size={size} />;
  if (category === '外食餐饮' || category === '家庭聚餐') return <Utensils size={size} />;
  if (category === '生活娱乐') return <Gamepad2 size={size} />;
  if (category === '奢侈品') return <Gem size={size} />;
  if (category === '旅游出行') return <Plane size={size} />;
  if (category === '日常饮食') return <ShoppingBasket size={size} />;
  if (category === '家庭保洁' || category === '美容护肤') return <Sparkles size={size} />;
  if (category === '体育运动') return <Dumbbell size={size} />;
  if (category === '生活杂物') return <Package size={size} />;
  if (category.toLowerCase().includes('tesla')) return <Car size={size} />;
  if (category === '生活缴费') return <Zap size={size} />;
  if (category === '交通费') return <Bus size={size} />;
  if (category.toLowerCase().includes('app')) return <Smartphone size={size} />;
  if (category === '咖啡豆') return <Coffee size={size} />;
  if (category === '理发') return <Scissors size={size} />;
  if (category === '送礼') return <Gift size={size} />;
  if (category === '固定支出') return <Calendar size={size} />;
  if (category.includes('私房钱')) return <Wallet size={size} />;

  if (category.includes('工资') || category.includes('薪')) return <Briefcase size={size} />;
  if (category.includes('奖') || category.includes('红包')) return <PlusCircle size={size} />;

  if (category.includes('购')) return <ShoppingCart size={size} />;
  if (category.includes('餐') || category.includes('吃')) return <Utensils size={size} />;
  if (category.includes('住') || category.includes('房')) return <Home size={size} />;
  if (category.includes('行') || category.includes('车') || category.includes('油')) return <Bus size={size} />;
  if (category.includes('医') || category.includes('药')) return <HeartPulse size={size} />;
  if (category.includes('教') || category.includes('学')) return <GraduationCap size={size} />;
  if (category.includes('乐') || category.includes('游')) return <Gamepad2 size={size} />;

  return <HelpCircle size={size} />;
};

interface TransactionListProps {
  transactions: Transaction[];
  members?: Member[];
  categories?: CategoryItem[];
  periodLabel?: string;
  filterType?: 'expense' | 'income' | 'all';
  onFilterTypeChange?: (type: 'expense' | 'income' | 'all') => void;
  filterMemberId?: string;
  onFilterMemberChange?: (memberId: string) => void;
  filterCategory?: string;
  onFilterCategoryChange?: (category: string) => void;
  filterTag?: string;
  onFilterTagChange?: (tag: string) => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  onClearFilters?: () => void;
  onDelete: (id: string) => void;
  onEdit: (transaction: Transaction) => void;
  canEdit: boolean;
}

const yuan = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const yuanInt = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 });

export const TransactionList: React.FC<TransactionListProps> = ({
  transactions,
  members = [],
  categories = [],
  periodLabel = '明细',
  filterType: controlledType,
  onFilterTypeChange,
  filterMemberId = 'all',
  onFilterMemberChange,
  filterCategory = '',
  onFilterCategoryChange,
  filterTag = '',
  onFilterTagChange,
  searchQuery = '',
  onSearchQueryChange,
  onClearFilters,
  onDelete,
  onEdit,
  canEdit,
}) => {
  const [internalType, setInternalType] = useState<'expense' | 'income' | 'all'>('expense');
  const [internalSearch, setInternalSearch] = useState('');
  const [activeTx, setActiveTx] = useState<Transaction | null>(null);

  const filterType = controlledType ?? internalType;
  const setFilterType = onFilterTypeChange ?? setInternalType;
  const query = onSearchQueryChange ? searchQuery : internalSearch;
  const setQuery = onSearchQueryChange ?? setInternalSearch;

  const categoryChoices = useMemo(() => [...new Set([
    ...categories.map(c => c.name),
    ...transactions.map(t => t.category),
  ])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-CN')), [categories, transactions]);

  const tagChoices = useMemo(() => [...new Set([
    ...categories.filter(c => !filterCategory || c.name === filterCategory).flatMap(c => c.subTags ?? []),
    ...transactions.filter(t => !filterCategory || t.category === filterCategory).flatMap(t => t.tags ?? []),
  ])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-CN')), [categories, transactions, filterCategory]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter(t => {
      if (filterType !== 'all' && t.type !== filterType) return false;
      if (filterMemberId !== 'all' && t.userId !== filterMemberId) return false;
      if (filterCategory && t.category !== filterCategory) return false;
      if (filterTag && !(t.tags ?? []).includes(filterTag)) return false;
      if (q) {
        const hay = [t.description, t.category, formatDisplayUserName(t.userName), ...(t.tags ?? [])].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, filterType, filterMemberId, filterCategory, filterTag, query]);

  const groupedData = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const item of filtered) {
      const group = groups.get(item.date) ?? [];
      group.push(item);
      groups.set(item.date, group);
    }
    return [...groups].sort(([a], [b]) => b.localeCompare(a));
  }, [filtered]);

  const expSum = useMemo(() => filtered.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0), [filtered]);
  const incSum = useMemo(() => filtered.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0), [filtered]);
  const hasActiveFilter = filterMemberId !== 'all' || !!filterCategory || !!filterTag || !!query.trim();

  const handleClear = () => {
    if (onClearFilters) onClearFilters();
    else setInternalSearch('');
  };

  return (
    <section aria-label="收支明细">
      <div className="filter-panel">
        <div className="filter-row1">
          <div className="seg-pill" role="group" aria-label="流水类型">
            {([['expense', '支出'], ['income', '收入'], ['all', '全部']] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filterType === key} onClick={() => setFilterType(key)}>
                {label}
              </button>
            ))}
          </div>
          <input
            className="search-input"
            type="search"
            aria-label="搜索明细"
            placeholder="搜索商户、标签或小票明细…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>

        {(onFilterMemberChange || onFilterCategoryChange) && (
          <div className="filter-chips">
            {onFilterMemberChange && (
              <>
                <button type="button" className="f-chip" aria-pressed={filterMemberId === 'all'} onClick={() => onFilterMemberChange('all')}>
                  全家
                </button>
                {members.map(member => (
                  <button
                    key={member.id}
                    type="button"
                    className="f-chip"
                    aria-pressed={filterMemberId === member.id}
                    onClick={() => onFilterMemberChange(member.id)}
                  >
                    {formatDisplayUserName(member.name)}
                  </button>
                ))}
              </>
            )}
            {onFilterCategoryChange && (
              <select
                className="f-select"
                aria-label="按分类筛选"
                value={filterCategory}
                onChange={e => {
                  onFilterCategoryChange(e.target.value);
                  onFilterTagChange?.('');
                }}
              >
                <option value="">全部分类</option>
                {categoryChoices.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            )}
            {onFilterTagChange && tagChoices.length > 0 && (
              <select
                className="f-select"
                aria-label="按标签筛选"
                value={filterTag}
                onChange={e => onFilterTagChange(e.target.value)}
              >
                <option value="">全部标签</option>
                {tagChoices.map(tag => <option key={tag} value={tag}>#{tag}</option>)}
              </select>
            )}
          </div>
        )}
      </div>

      <div className="sum-banner">
        <span>
          {hasActiveFilter ? '筛选合计' : periodLabel} · 共 <b>{filtered.length}</b> 笔
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {hasActiveFilter && (
            <button
              type="button"
              style={{ fontSize: 12, color: 'var(--terracotta)', fontWeight: 700, whiteSpace: 'nowrap' }}
              onClick={handleClear}
            >
              清除筛选
            </button>
          )}
          <b className="ledger-num">
            {filterType === 'income'
              ? `+${yuan.format(incSum)}`
              : filterType === 'expense'
                ? yuan.format(expSum)
                : `支 ${yuanInt.format(expSum)} / 收 ${yuanInt.format(incSum)}`}
          </b>
        </div>
      </div>

      {groupedData.length === 0 && (
        <div className="j-card" style={{ textAlign: 'center', color: 'var(--muted)', padding: '28px 14px' }}>
          这个条件下还没有{filterType === 'income' ? '收入' : filterType === 'expense' ? '支出' : '收支'}记录。
        </div>
      )}

      {groupedData.map(([date, items]) => {
        const dayNet = items.reduce((sum, item) => sum + (item.type === 'income' ? item.amount : -item.amount), 0);
        return (
          <section className="j-card" key={date} aria-label={date}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', paddingBottom: 6, borderBottom: '1px solid #f2ebe0' }}>
              <time dateTime={date}>{date}</time>
              <span className="ledger-num">{dayNet >= 0 ? '+' : '−'}¥{Math.abs(dayNet).toFixed(2)}</span>
            </div>
            {items.map(t => {
              const host = isHostName(t.userName);
              const title = t.bill_source_ids?.length ? t.description.split('\n', 1)[0] : t.description || t.category;
              return (
                <div key={t.id} className="tx-item">
                  <button
                    type="button"
                    className="tx-row"
                    onClick={() => { if (canEdit) setActiveTx(t); }}
                  >
                    <span
                      className="tx-ico"
                      style={{
                        background: host ? 'var(--terracotta-soft)' : 'var(--sage-soft)',
                        color: host ? 'var(--terracotta)' : 'var(--sage)',
                      }}
                      aria-hidden="true"
                    >
                      {getCategoryIcon(t.category, 16)}
                    </span>
                    <span style={{ minWidth: 0 }}>
                      <b className="ledger-truncate" style={{ display: 'block', fontSize: 13 }}>{title}</b>
                      <small style={{ display: 'block', color: 'var(--muted)', fontSize: 11, marginTop: 2 }}>
                        <span style={{ color: host ? 'var(--terracotta)' : 'var(--sage)', fontWeight: 600 }}>
                          {formatDisplayUserName(t.userName)}
                        </span>
                        {' · '}
                        {[t.category, ...(t.tags ?? []).map(tag => '#' + tag)].filter(Boolean).join(' · ')}
                      </small>
                    </span>
                    <b
                      className="ledger-num"
                      style={{ fontSize: 14, color: t.type === 'income' ? 'var(--sage)' : 'var(--ink)', whiteSpace: 'nowrap' }}
                    >
                      {t.type === 'income' ? '+' : '−'}¥{t.amount.toFixed(2)}
                    </b>
                  </button>
                  {!!t.bill_source_ids?.length && (
                    <details className="tx-details-note">
                      <summary>查看备注 · {t.bill_source_ids.length} 笔明细</summary>
                      <div>{t.description.split('\n').slice(1).join('\n')}</div>
                    </details>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}

      {activeTx && (
        <div className="j-backdrop" role="dialog" aria-modal="true" aria-label="账目详情与操作" onClick={() => setActiveTx(null)}>
          <div className="j-sheet" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <b style={{ fontSize: 15 }}>账目详情与操作</b>
              <button type="button" style={{ color: 'var(--muted)', padding: 4 }} aria-label="关闭" onClick={() => setActiveTx(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="j-card" style={{ margin: 0 }}>
              <div className="ledger-num ledger-serif" style={{ fontSize: 26 }}>
                {activeTx.type === 'income' ? '+' : '−'}{yuan.format(activeTx.amount)}
              </div>
              <b style={{ display: 'block', marginTop: 4 }}>
                {activeTx.bill_source_ids?.length ? activeTx.description.split('\n', 1)[0] : activeTx.description || activeTx.category}
              </b>
              <small style={{ display: 'block', color: 'var(--muted)', fontSize: 12, marginTop: 3 }}>
                {activeTx.date} · 记录人：{formatDisplayUserName(activeTx.userName)} · {activeTx.category}{' '}
                {(activeTx.tags ?? []).map(tag => `#${tag}`).join(' ')}
              </small>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                type="button"
                className="j-btn-sec"
                style={{ color: 'var(--crimson)' }}
                onClick={() => {
                  const target = activeTx.id;
                  setActiveTx(null);
                  onDelete(target);
                }}
              >
                <Trash2 size={15} /> 删除这笔
              </button>
              <button
                type="button"
                className="j-btn-pri"
                onClick={() => {
                  const target = activeTx;
                  setActiveTx(null);
                  onEdit(target);
                }}
              >
                <Pencil size={15} /> 编辑账目
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
