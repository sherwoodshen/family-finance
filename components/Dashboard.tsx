import React, { useMemo, useState } from 'react';
import { Transaction, Budget, Member } from '../types';
import { GlassCard } from './GlassCard';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend } from 'recharts';
import { AlertCircle, List, PieChart as PieChartIcon } from 'lucide-react';
import { getCategoryIcon } from './TransactionList';

export const FOCUS_CATEGORIES = ['日常饮食', '体育运动', '生活娱乐', '生活杂物', '服装'] as const;

interface DashboardProps {
  transactions: Transaction[];
  budgets: Budget[];
  currentDateStr: string; // YYYY-MM or YYYY
  viewMode: 'month' | 'year';
  members: Member[];
  selectedMemberId: string | 'all';
  selectedCategory: string;
  selectedTag: string;
  onSelectCategory?: (category: string) => void;
}

export function matchesAnalysisFilters(transaction: Transaction, memberId: string, category: string, tag: string) {
  return (memberId === 'all' || transaction.userId === memberId)
    && (!category || transaction.category === category)
    && (!tag || (transaction.tags ?? []).includes(tag));
}

const COLORS = ['#c85a32', '#243d30', '#4a7c59', '#d9822b', '#8d5b4c', '#7b6f63', '#a95550', '#6b7f72'];
const yuan = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });

export const Dashboard: React.FC<DashboardProps> = ({
  transactions, budgets, currentDateStr, viewMode, selectedMemberId, selectedCategory, selectedTag, onSelectCategory,
}) => {
  const [compositionView, setCompositionView] = useState<'category' | 'tag'>('category');
  const [chartView, setChartView] = useState<'trend' | 'composition'>('trend');

  const filteredTransactions = useMemo(() => {
    const year = currentDateStr.split('-')[0];
    const filtered = viewMode === 'month'
      ? transactions.filter(t => t.date.startsWith(currentDateStr))
      : transactions.filter(t => t.date.startsWith(year));
    return filtered.filter(t => matchesAnalysisFilters(t, selectedMemberId, selectedCategory, selectedTag));
  }, [transactions, currentDateStr, viewMode, selectedMemberId, selectedCategory, selectedTag]);

  const expense = useMemo(() => filteredTransactions
    .filter(t => t.type === 'expense')
    .reduce((sum, transaction) => sum + transaction.amount, 0), [filteredTransactions]);

  const focusStats = useMemo(() => {
    const factor = viewMode === 'year' ? 12 : 1;
    const expenses = filteredTransactions.filter(t => t.type === 'expense');
    return FOCUS_CATEGORIES.map(category => {
      const spent = expenses.filter(t => t.category === category).reduce((sum, t) => sum + t.amount, 0);
      const budget = budgets.find(b => b.category === category);
      const refLimit = budget ? Math.round((budget.limit / 12) * factor) : 0;
      const pct = refLimit > 0 ? Math.round((spent / refLimit) * 100) : 0;
      return { category, spent, refLimit, pct };
    });
  }, [filteredTransactions, budgets, viewMode]);

  const focusTotal = useMemo(() => focusStats.reduce((sum, item) => sum + item.spent, 0), [focusStats]);

  const categoryData = useMemo(() => {
    const expenses = filteredTransactions.filter(t => t.type === 'expense');
    const map = new Map<string, number>();
    expenses.forEach(t => {
      map.set(t.category, (map.get(t.category) || 0) + t.amount);
    });
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filteredTransactions]);

  const tagData = useMemo(() => {
    const expenses = filteredTransactions.filter(t => t.type === 'expense');
    const map = new Map<string, number>();
    expenses.forEach(t => {
      if (t.tags && t.tags.length > 0) {
        t.tags.forEach(tag => {
          const key = `${t.category}·${tag}`;
          map.set(key, (map.get(key) || 0) + t.amount);
        });
      } else {
        const key = `${t.category}·无标签`;
        map.set(key, (map.get(key) || 0) + t.amount);
      }
    });
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [filteredTransactions]);

  const trendData = useMemo(() => {
    if (viewMode === 'month') {
      const [year, month] = currentDateStr.split('-').map(Number);
      const daysInMonth = new Date(year, month, 0).getDate();
      const days = Array.from({ length: daysInMonth }, (_, i) => {
        const d = i + 1;
        const dateStr = `${currentDateStr}-${d.toString().padStart(2, '0')}`;
        return { name: `${d}日`, income: 0, expense: 0, date: dateStr };
      });
      filteredTransactions.forEach(t => {
        const dayIndex = parseInt(t.date.split('-')[2], 10) - 1;
        if (dayIndex >= 0 && dayIndex < days.length) {
          if (t.type === 'income') days[dayIndex].income += t.amount;
          else days[dayIndex].expense += t.amount;
        }
      });
      return days;
    }

    const months = Array.from({ length: 12 }, (_, i) => ({
      name: `${i + 1}月`, income: 0, expense: 0, key: `${currentDateStr}-${(i + 1).toString().padStart(2, '0')}`,
    }));
    filteredTransactions.forEach(t => {
      const monthIndex = parseInt(t.date.split('-')[1], 10) - 1;
      if (monthIndex >= 0 && monthIndex < 12) {
        if (t.type === 'income') months[monthIndex].income += t.amount;
        else months[monthIndex].expense += t.amount;
      }
    });
    return months;
  }, [filteredTransactions, viewMode, currentDateStr]);

  return (
    <div style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
      <section className="ledger-analysis-hero" aria-label="支出总额">
        <p>{viewMode === 'month' ? '本月共同支出' : '本年共同支出'}</p>
        <strong>{yuan.format(expense)}</strong>
      </section>

      <section className="j-card" style={{ margin: 0, display: 'grid', gap: 10 }} aria-label="重点生活分类概览">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <b style={{ fontSize: 14 }}>重点生活分类 · {viewMode === 'month' ? '本月' : '本年'}共同花费</b>
          <b className="ledger-num" style={{ color: 'var(--terracotta)', fontSize: 15 }}>{yuan.format(focusTotal)}</b>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          {focusStats.map((item, idx) => (
            <button
              key={item.category}
              type="button"
              onClick={() => onSelectCategory?.(item.category)}
              style={{
                ...(idx === 0 ? { gridColumn: 'span 2' } : {}),
                padding: '9px 10px',
                borderRadius: 12,
                background: '#f8f3eb',
                textAlign: 'left',
                display: 'grid',
                gap: 2,
              }}
            >
              <span style={{ fontSize: 11, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                {getCategoryIcon(item.category, 13)} {item.category}
              </span>
              <b className="ledger-num" style={{ fontSize: 14 }}>{yuan.format(item.spent)}</b>
              <small style={{ fontSize: 10, color: 'var(--muted)' }}>
                {item.refLimit ? `参考 ¥${item.refLimit} (${item.pct}%)` : '未设参考'}
              </small>
            </button>
          ))}
        </div>
      </section>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="seg-pill" role="group" aria-label="分析图表">
          <button type="button" aria-pressed={chartView === 'trend'} onClick={() => setChartView('trend')}>收支趋势</button>
          <button type="button" aria-pressed={chartView === 'composition'} onClick={() => setChartView('composition')}>支出构成</button>
        </div>
      </div>

      <div className="ledger-analysis-chart">
        {chartView === 'trend' ? (
          <GlassCard title={viewMode === 'month' ? '当月收支趋势' : '年度收支趋势'}>
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(44, 36, 30, 0.08)" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#7b6f63' }} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: '#7b6f63' }}
                    tickFormatter={(value) => value >= 1000 ? `${value / 1000}k` : value}
                  />
                  <RechartsTooltip
                    cursor={{ fill: 'rgba(200, 90, 50, 0.06)' }}
                    contentStyle={{ backgroundColor: '#fffefb', borderRadius: '12px', border: '1px solid #e6dfd3', boxShadow: '0 8px 24px rgba(44,36,30,0.1)' }}
                  />
                  <Legend iconType="circle" />
                  <Bar dataKey="income" name="收入" fill="#4a7c59" radius={[4, 4, 0, 0]} stackId="a" />
                  <Bar dataKey="expense" name="支出" fill="#c85a32" radius={[4, 4, 0, 0]} stackId="a" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>
        ) : (
          <GlassCard
            title="支出构成"
            action={
              <button
                type="button"
                onClick={() => setCompositionView(prev => prev === 'category' ? 'tag' : 'category')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors"
                style={{ color: 'var(--terracotta)', background: 'var(--terracotta-soft)' }}
                title={compositionView === 'category' ? '切换到详细标签构成' : '切换到分类构成'}
              >
                {compositionView === 'category' ? (
                  <>
                    <span>详细构成</span>
                    <List size={14} />
                  </>
                ) : (
                  <>
                    <span>分类构成</span>
                    <PieChartIcon size={14} />
                  </>
                )}
              </button>
            }
          >
            {compositionView === 'category' ? (
              categoryData.length > 0 ? (
                <div className="flex flex-col sm:flex-row items-center gap-3 sm:h-[270px]">
                  <div className="w-full sm:w-1/2 h-[200px] sm:h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryData}
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={76}
                          paddingAngle={4}
                          dataKey="value"
                        >
                          {categoryData.map((_entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <RechartsTooltip formatter={(value: number) => yuan.format(value)} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="w-full sm:w-1/2 max-h-[180px] sm:max-h-full sm:h-full overflow-y-auto p-2">
                    <div className="space-y-2">
                      {categoryData.map((item, index) => (
                        <div key={item.name} className="flex justify-between items-center text-sm">
                          <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }}></span>
                            <span style={{ color: 'var(--ink)' }}>{item.name}</span>
                          </div>
                          <span className="ledger-num" style={{ color: 'var(--muted)' }}>{yuan.format(item.value)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="h-[260px] flex flex-col items-center justify-center" style={{ color: 'var(--muted)' }}>
                  <AlertCircle size={40} className="mb-2 opacity-50" />
                  <p>该时段暂无支出记录</p>
                </div>
              )
            ) : (
              tagData.length > 0 ? (
                <div className="h-[290px] w-full flex flex-col">
                  <p className="text-xs mb-1 text-center" style={{ color: 'var(--muted)' }}>
                    {viewMode === 'month' ? '当月' : '本年'}标签统计 (前10名)
                  </p>
                  <p className="mb-2 text-center text-xs" style={{ color: 'var(--muted)' }}>同一笔账可以有多个标签，标签金额不可相加。</p>
                  <div className="flex-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart layout="vertical" data={tagData} margin={{ top: 5, right: 24, left: 16, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="rgba(44,36,30,0.06)" />
                        <XAxis type="number" hide />
                        <YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 11, fill: '#7b6f63' }} interval={0} />
                        <RechartsTooltip
                          cursor={{ fill: 'rgba(200,90,50,0.06)' }}
                          contentStyle={{ backgroundColor: '#fffefb', borderRadius: '12px', border: '1px solid #e6dfd3' }}
                          formatter={(value: number) => [yuan.format(value), '支出']}
                        />
                        <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={16}>
                          {tagData.map((_entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="h-[260px] flex flex-col items-center justify-center" style={{ color: 'var(--muted)' }}>
                  <AlertCircle size={40} className="mb-2 opacity-50" />
                  <p>暂无标签数据</p>
                  <p className="text-xs mt-1">记账时添加 #标签 即可在此查看</p>
                </div>
              )
            )}
          </GlassCard>
        )}
      </div>
    </div>
  );
};
