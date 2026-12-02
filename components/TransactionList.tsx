import React, { useState, useMemo } from 'react';
import { Transaction } from '../types';
import { 
  Trash2, ShoppingCart, Coffee, Home, Bus, HeartPulse, GraduationCap, 
  Gamepad2, Briefcase, PlusCircle, HelpCircle, User, Hash,
  Shirt, Utensils, Plane, Gem, ShoppingBasket, Sparkles, Dumbbell, 
  Package, Car, Zap, Smartphone, Scissors, Gift, Calendar, Pencil, Wallet,
  TrendingUp, TrendingDown
} from 'lucide-react';

interface TransactionListProps {
  transactions: Transaction[];
  onDelete: (id: string) => void;
  onEdit: (transaction: Transaction) => void;
  canEdit: boolean;
}

const getCategoryIcon = (category: string) => {
  // Exact match for new categories
  if (category === '服装') return <Shirt size={18} />;
  if (category === '外食餐饮') return <Utensils size={18} />;
  if (category === '生活娱乐') return <Gamepad2 size={18} />;
  if (category === '奢侈品') return <Gem size={18} />;
  if (category === '旅游出行') return <Plane size={18} />;
  if (category === '日常饮食') return <ShoppingBasket size={18} />;
  if (category === '美容护肤') return <Sparkles size={18} />;
  if (category === '体育运动') return <Dumbbell size={18} />;
  if (category === '生活杂物') return <Package size={18} />;
  if (category.toLowerCase().includes('tesla')) return <Car size={18} />;
  if (category === '生活缴费') return <Zap size={18} />;
  if (category === '交通费') return <Bus size={18} />;
  if (category.toLowerCase().includes('app')) return <Smartphone size={18} />;
  if (category === '咖啡豆') return <Coffee size={18} />;
  if (category === '理发') return <Scissors size={18} />;
  if (category === '送礼') return <Gift size={18} />;
  if (category === '固定支出') return <Calendar size={18} />;
  if (category === '家庭聚餐') return <Utensils size={18} />;
  if (category.includes('私房钱')) return <Wallet size={18} />;
  
  // Income
  if (category.includes('工资') || category.includes('薪')) return <Briefcase size={18} />;
  if (category.includes('奖') || category.includes('红包')) return <PlusCircle size={18} />;

  // Heuristics for others
  if (category.includes('购')) return <ShoppingCart size={18} />;
  if (category.includes('餐') || category.includes('吃')) return <Utensils size={18} />;
  if (category.includes('住') || category.includes('房')) return <Home size={18} />;
  if (category.includes('行') || category.includes('车') || category.includes('油')) return <Bus size={18} />;
  if (category.includes('医') || category.includes('药')) return <HeartPulse size={18} />;
  if (category.includes('教') || category.includes('学')) return <GraduationCap size={18} />;
  if (category.includes('乐') || category.includes('游')) return <Gamepad2 size={18} />;
  
  return <HelpCircle size={18} />;
};

export const TransactionList: React.FC<TransactionListProps> = ({ transactions, onDelete, onEdit, canEdit }) => {
  const [filterType, setFilterType] = useState<'expense' | 'income'>('expense');
  const groupedData = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const item of transactions) {
      if (item.type !== filterType) continue;
      const group = groups.get(item.date) ?? [];
      group.push(item);
      groups.set(item.date, group);
    }
    return [...groups].sort(([a], [b]) => b.localeCompare(a));
  }, [transactions, filterType]);

  return (
    <section className="ledger-records" aria-labelledby="ledger-records-title">
      <header>
        <h2 id="ledger-records-title">流水</h2>
        <div className="ledger-segment">
          <button aria-pressed={filterType === 'expense'} onClick={() => setFilterType('expense')}>支出</button>
          <button aria-pressed={filterType === 'income'} onClick={() => setFilterType('income')}>收入</button>
        </div>
      </header>
      {groupedData.length === 0 && <p className="ledger-empty">这个时段还没有{filterType === 'income' ? '收入' : '支出'}记录。</p>}
      {groupedData.map(([date, items]) => (
        <section key={date} aria-label={date}>
          <div className="ledger-date"><time dateTime={date}>{date}</time><span>¥{items.reduce((sum, item) => sum + item.amount, 0).toFixed(2)}</span></div>
          {items.map(t => (
            <div className="ledger-row" key={t.id}>
              <div className="ledger-row-icon" aria-hidden="true">{getCategoryIcon(t.category)}</div>
              <div className="ledger-row-copy">
                <strong>{t.bill_source_ids?.length ? t.description.split('\n', 1)[0] : t.description || t.category}</strong>
                {!!t.bill_source_ids?.length && <details className="ledger-receipt-note">
                  <summary>查看备注 · {t.bill_source_ids.length} 笔明细</summary>
                  <div>{t.description.split('\n').slice(1).join('\n')}</div>
                </details>}
                <small>{[t.category, t.userName, ...(t.tags ?? []).map(tag => '#' + tag)].filter(Boolean).join(' · ')}</small>
              </div>
              <b className="ledger-row-amount">{t.type === 'income' ? '+' : '−'}¥{t.amount.toFixed(2)}</b>
              {canEdit && <div className="ledger-row-actions">
                <button onClick={() => onEdit(t)} aria-label={`编辑${t.description || t.category}`}><Pencil size={16} /></button>
                <button onClick={() => onDelete(t.id)} aria-label={`删除${t.description || t.category}`}><Trash2 size={16} /></button>
              </div>}
            </div>
          ))}
        </section>
      ))}
    </section>
  );
};
