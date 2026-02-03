import React, { useMemo, useState } from 'react';
import { Transaction, Budget, ExpenseSummary, Member } from '../types';
import { GlassCard } from './GlassCard';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend } from 'recharts';
import { TrendingUp, TrendingDown, Wallet, AlertCircle, CalendarRange, List, PieChart as PieChartIcon, Info } from 'lucide-react';

interface DashboardProps {
  transactions: Transaction[];
  budgets: Budget[];
  currentDateStr: string; // YYYY-MM or YYYY
  viewMode: 'month' | 'year';
  members: Member[];
  selectedMemberId: string | 'all';
}

const COLORS = ['#8884d8', '#82ca9d', '#ffc658', '#ff8042', '#a4de6c', '#d0ed57', '#83a6ed', '#8dd1e1'];

export const Dashboard: React.FC<DashboardProps> = ({ 
  transactions, budgets, currentDateStr, viewMode, selectedMemberId, members 
}) => {
  const [compositionView, setCompositionView] = useState<'category' | 'tag'>('category');
  
  // 1. Filter Transactions based on ViewMode and Member
  const filteredTransactions = useMemo(() => {
    let filtered = transactions;

    // Filter by Date
    if (viewMode === 'month') {
      filtered = filtered.filter(t => t.date.startsWith(currentDateStr));
    } else {
      // Year mode
      const year = currentDateStr.split('-')[0];
      filtered = filtered.filter(t => t.date.startsWith(year));
    }

    // Filter by Member
    if (selectedMemberId !== 'all') {
      filtered = filtered.filter(t => t.userId === selectedMemberId);
    }

    return filtered;
  }, [transactions, currentDateStr, viewMode, selectedMemberId]);

  // 2. Calculate Stats
  const stats = useMemo(() => {
    const income = filteredTransactions
      .filter(t => t.type === 'income')
      .reduce((acc, curr) => acc + curr.amount, 0);
    
    const expense = filteredTransactions
      .filter(t => t.type === 'expense')
      .reduce((acc, curr) => acc + curr.amount, 0);

    return { income, expense, balance: income - expense };
  }, [filteredTransactions]);

  // 3. Category Data for Pie Chart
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

  // 4. Tag Data for Bar Chart
  const tagData = useMemo(() => {
    const expenses = filteredTransactions.filter(t => t.type === 'expense');
    const map = new Map<string, number>();

    expenses.forEach(t => {
      if (t.tags && t.tags.length > 0) {
        t.tags.forEach(tag => {
           // Combine Category and Tag as requested: "Category·Tag"
           const key = `${t.category}·${tag}`;
           map.set(key, (map.get(key) || 0) + t.amount);
        });
      } else {
         // Handle untagged items clearly
         const key = `${t.category}·无标签`;
         map.set(key, (map.get(key) || 0) + t.amount);
      }
    });

    // Sort by value desc and take top 10
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [filteredTransactions]);

  // 5. Trend Data for Bar Chart
  const trendData = useMemo(() => {
    if (viewMode === 'month') {
      // Daily trend for the month
      // Get number of days in month
      const [year, month] = currentDateStr.split('-').map(Number);
      const daysInMonth = new Date(year, month, 0).getDate();
      
      const days = Array.from({ length: daysInMonth }, (_, i) => {
        const d = i + 1;
        const dateStr = `${currentDateStr}-${d.toString().padStart(2, '0')}`;
        return { name: `${d}日`, income: 0, expense: 0, date: dateStr };
      });

      filteredTransactions.forEach(t => {
        const dayIndex = parseInt(t.date.split('-')[2]) - 1;
        if (dayIndex >= 0 && dayIndex < days.length) {
          if (t.type === 'income') days[dayIndex].income += t.amount;
          else days[dayIndex].expense += t.amount;
        }
      });
      return days;

    } else {
      // Monthly trend for the year
      const months = Array.from({ length: 12 }, (_, i) => ({
        name: `${i + 1}月`, income: 0, expense: 0, key: `${currentDateStr}-${(i + 1).toString().padStart(2, '0')}`
      }));

      filteredTransactions.forEach(t => {
        const monthIndex = parseInt(t.date.split('-')[1]) - 1;
        if (monthIndex >= 0 && monthIndex < 12) {
          if (t.type === 'income') months[monthIndex].income += t.amount;
          else months[monthIndex].expense += t.amount;
        }
      });
      return months;
    }
  }, [filteredTransactions, viewMode, currentDateStr]);

  // 6. Budget Calculation (Annual)
  const budgetSummary = useMemo(() => {
    const currentYear = currentDateStr.split('-')[0];
    
    // Always fetch ALL transactions for the year to calculate accurate remaining budget
    let annualExpenses = transactions.filter(t => t.type === 'expense' && t.date.startsWith(currentYear));
    
    return budgets.map(b => {
      const spent = annualExpenses
        .filter(t => t.category === b.category)
        .reduce((sum, t) => sum + t.amount, 0);
      return {
        category: b.category,
        spent,
        limit: b.limit,
        remaining: b.limit - spent,
        description: b.description
      };
    }).sort((a, b) => (b.spent / b.limit) - (a.spent / a.limit)); 
  }, [transactions, budgets, currentDateStr]);

  // 7. Total Budget Stats
  const totalBudgetStats = useMemo(() => {
    const totalLimit = budgetSummary.reduce((sum, item) => sum + item.limit, 0);
    const totalSpent = budgetSummary.reduce((sum, item) => sum + item.spent, 0);
    const percentage = totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0;
    
    return { totalLimit, totalSpent, percentage };
  }, [budgetSummary]);

  return (
    <div className="space-y-6 mb-8">
      {/* 1. Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <GlassCard className="flex items-center gap-4 text-green-700 bg-green-50/30">
          <div className="p-3 bg-green-200/50 rounded-full"><TrendingUp size={24} /></div>
          <div>
            <p className="text-sm opacity-70">{viewMode === 'month' ? '本月' : '本年'}收入</p>
            <p className="text-2xl font-bold">¥{stats.income.toFixed(2)}</p>
          </div>
        </GlassCard>

        <GlassCard className="flex items-center gap-4 text-red-700 bg-red-50/30">
          <div className="p-3 bg-red-200/50 rounded-full"><TrendingDown size={24} /></div>
          <div>
            <p className="text-sm opacity-70">{viewMode === 'month' ? '本月' : '本年'}支出</p>
            <p className="text-2xl font-bold">¥{stats.expense.toFixed(2)}</p>
          </div>
        </GlassCard>

        <GlassCard className="flex items-center gap-4 text-indigo-700 bg-indigo-50/30">
          <div className="p-3 bg-indigo-200/50 rounded-full"><Wallet size={24} /></div>
          <div>
            <p className="text-sm opacity-70">结余</p>
            <p className="text-2xl font-bold">¥{stats.balance.toFixed(2)}</p>
          </div>
        </GlassCard>
      </div>

      {/* 2. Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Trend Chart */}
        <GlassCard title={viewMode === 'month' ? "当月收支趋势" : "年度收支趋势"}>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.1)" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 12, fill: '#666'}} />
                <YAxis 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{fontSize: 12, fill: '#666'}} 
                  tickFormatter={(value) => value >= 1000 ? `${value / 1000}k` : value}
                />
                <RechartsTooltip 
                  cursor={{fill: 'rgba(0,0,0,0.05)'}}
                  contentStyle={{ backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                />
                <Legend iconType="circle" />
                <Bar dataKey="income" name="收入" fill="#82ca9d" radius={[4, 4, 0, 0]} stackId="a" />
                <Bar dataKey="expense" name="支出" fill="#8884d8" radius={[4, 4, 0, 0]} stackId="a" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        {/* Composition Chart (Pie/Bar) */}
        <GlassCard 
            title="支出构成"
            action={
                <button
                    onClick={() => setCompositionView(prev => prev === 'category' ? 'tag' : 'category')}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-100"
                    title={compositionView === 'category' ? "切换到详细标签构成" : "切换到分类构成"}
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
              // CATEGORY PIE CHART
              categoryData.length > 0 ? (
                <div className="flex flex-col sm:flex-row items-center h-[300px]">
                  <div className="w-full sm:w-1/2 h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={80}
                          paddingAngle={5}
                          dataKey="value"
                        >
                          {categoryData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <RechartsTooltip formatter={(value: number) => `¥${value}`} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  {/* Legend List */}
                  <div className="w-full sm:w-1/2 h-full overflow-y-auto custom-scrollbar p-2">
                     <div className="space-y-2">
                        {categoryData.map((item, index) => (
                          <div key={item.name} className="flex justify-between items-center text-sm">
                            <div className="flex items-center gap-2">
                              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }}></span>
                              <span className="text-gray-700">{item.name}</span>
                            </div>
                            <span className="font-mono text-gray-600">¥{item.value}</span>
                          </div>
                        ))}
                     </div>
                  </div>
                </div>
              ) : (
                 <div className="h-[300px] flex flex-col items-center justify-center text-gray-400">
                    <AlertCircle size={48} className="mb-2 opacity-50"/>
                    <p>该时段暂无支出记录</p>
                 </div>
              )
          ) : (
              // TAG BAR CHART
              tagData.length > 0 ? (
                  <div className="h-[300px] w-full flex flex-col">
                    <p className="text-xs text-gray-400 mb-2 text-center">
                        {viewMode === 'month' ? '当月' : '本年'}标签统计 (前10名)
                    </p>
                    <div className="flex-1">
                        <ResponsiveContainer width="100%" height="100%">
                        <BarChart layout="vertical" data={tagData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="rgba(0,0,0,0.05)" />
                            <XAxis type="number" hide />
                            {/* Increased width to accommodate 'Category · Tag' label */}
                            <YAxis 
                                dataKey="name" 
                                type="category" 
                                width={110} 
                                tick={{fontSize: 11, fill: '#666'}} 
                                interval={0}
                            />
                            <RechartsTooltip 
                                cursor={{fill: 'rgba(0,0,0,0.05)'}}
                                contentStyle={{ backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                formatter={(value: number) => [`¥${value}`, '支出']}
                            />
                            <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={16}>
                                {
                                    tagData.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                    ))
                                }
                            </Bar>
                        </BarChart>
                        </ResponsiveContainer>
                    </div>
                  </div>
              ) : (
                  <div className="h-[300px] flex flex-col items-center justify-center text-gray-400">
                    <AlertCircle size={48} className="mb-2 opacity-50"/>
                    <p>暂无标签数据</p>
                    <p className="text-xs mt-1">记账时添加 #标签 即可在此查看</p>
                  </div>
              )
          )}
        </GlassCard>
      </div>

      {/* 3. Budget Progress */}
      <GlassCard 
        title="年度预算执行 (全家)" 
        className="overflow-hidden"
        action={
            <div className="flex flex-col items-end">
                <div className="text-sm font-bold text-indigo-900 font-mono">
                   ¥{totalBudgetStats.totalSpent.toFixed(0)} 
                   <span className="text-gray-400 font-normal mx-1">/</span> 
                   ¥{totalBudgetStats.totalLimit.toFixed(0)}
                </div>
            </div>
        }
      >
         {/* Total Progress Bar */}
         <div className="mb-6">
            <div className="h-4 bg-gray-100 rounded-full overflow-hidden border border-gray-200 shadow-inner relative">
                <div 
                  className={`h-full rounded-full transition-all duration-1000 flex items-center justify-end pr-2 text-[10px] text-white font-bold shadow-sm ${
                    totalBudgetStats.totalSpent > totalBudgetStats.totalLimit 
                        ? 'bg-gradient-to-r from-red-500 to-red-600' 
                        : 'bg-gradient-to-r from-blue-400 to-indigo-500'
                  }`}
                  style={{ width: `${Math.min(100, totalBudgetStats.percentage)}%` }}
                >
                   {totalBudgetStats.percentage.toFixed(1)}%
                </div>
            </div>
            <div className="flex justify-between mt-1 text-xs text-gray-400 px-1">
                <span>0%</span>
                <span>{totalBudgetStats.totalSpent > totalBudgetStats.totalLimit ? '已超支' : '总体进度'}</span>
                <span>100%</span>
            </div>
         </div>

         <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6 max-h-[300px] overflow-y-auto pr-2">
            {budgetSummary.map((item) => {
              const percentage = Math.min(100, (item.spent / item.limit) * 100);
              const isOver = item.spent > item.limit;
              
              return (
                <div key={item.category} className="mb-2 group">
                  <div className="flex justify-between text-sm mb-1">
                    <div className="flex items-center gap-2">
                        <span className="font-medium text-gray-700">{item.category}</span>
                        {item.description && (
                            <div className="group/tooltip relative">
                                <Info size={14} className="text-gray-400 cursor-help" />
                                <div className="absolute left-0 bottom-full mb-2 w-48 p-2 bg-gray-800 text-white text-xs rounded-lg shadow-xl opacity-0 group-hover/tooltip:opacity-100 transition-opacity pointer-events-none z-10">
                                    {item.description}
                                </div>
                            </div>
                        )}
                    </div>
                    <span className={`font-mono ${isOver ? 'text-red-600 font-bold' : 'text-gray-500'}`}>
                      {isOver ? `超支 ¥${(item.spent - item.limit).toFixed(0)}` : `剩余 ¥${item.remaining.toFixed(0)}`}
                    </span>
                  </div>
                  
                  {item.description && (
                      <p className="text-[10px] text-gray-400 mb-1 truncate">{item.description}</p>
                  )}

                  <div className="h-4 bg-gray-100 rounded-full overflow-hidden border border-gray-100">
                    <div 
                      className={`h-full rounded-full transition-all duration-1000 flex items-center justify-end pr-2 text-[10px] text-white font-bold ${
                        isOver ? 'bg-red-500' : percentage > 85 ? 'bg-orange-400' : 'bg-green-500'
                      }`}
                      style={{ width: `${percentage}%` }}
                    >
                      {percentage > 20 && `${percentage.toFixed(0)}%`}
                    </div>
                  </div>
                  <div className="flex justify-between text-xs text-gray-400 mt-1">
                    <span>已用: {item.spent.toFixed(0)}</span>
                    <span>限额: {item.limit}</span>
                  </div>
                </div>
              );
            })}
         </div>
      </GlassCard>
    </div>
  );
};