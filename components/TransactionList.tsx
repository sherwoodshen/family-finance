import React from 'react';
import { Transaction } from '../types';
import { GlassCard } from './GlassCard';
import { 
  Trash2, ShoppingCart, Coffee, Home, Bus, HeartPulse, GraduationCap, 
  Gamepad2, Briefcase, PlusCircle, HelpCircle, User, Hash,
  Shirt, Utensils, Plane, Gem, ShoppingBasket, Sparkles, Dumbbell, 
  Package, Car, Zap, Smartphone, Scissors, Gift, Calendar, Pencil, Wallet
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
  // Show all filtered transactions sorted by date
  const displayList = [...transactions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <GlassCard title="收支明细" className="h-full">
      {displayList.length === 0 ? (
        <div className="text-center py-10 text-gray-500">
          <p>暂无记录</p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
          {displayList.map((t) => (
            <div key={t.id} className="group flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-xl hover:bg-white/40 transition-colors border border-transparent hover:border-white/30 gap-3">
              
              <div className="flex items-start gap-3 overflow-hidden">
                <div className={`p-2 rounded-lg mt-1 ${t.type === 'income' ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                  {getCategoryIcon(t.category)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-gray-800">{t.category}</p>
                    {t.tags && t.tags.length > 0 && (
                      <div className="flex gap-1 overflow-x-auto no-scrollbar">
                        {t.tags.map(tag => (
                          <span key={tag} className="text-[10px] bg-indigo-50 text-indigo-600 px-1.5 py-0.5 rounded-md whitespace-nowrap">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mt-1">
                     <span>{t.date}</span>
                     {t.description && t.description !== t.category && (
                       <>
                        <span>•</span>
                        <span className="truncate max-w-[120px]" title={t.description}>{t.description}</span>
                       </>
                     )}
                     <span className="flex items-center gap-1 bg-gray-100 px-1.5 rounded text-gray-600">
                       <User size={10} /> {t.userName}
                     </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto mt-2 sm:mt-0">
                <span className={`font-bold font-mono text-lg ${t.type === 'income' ? 'text-green-600' : 'text-gray-800'}`}>
                  {t.type === 'income' ? '+' : '-'} {t.amount.toFixed(2)}
                </span>
                {canEdit && (
                  <div className="flex items-center gap-1">
                     <button 
                        onClick={() => onEdit(t)}
                        className="p-2 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-full transition-all"
                        title="编辑"
                      >
                        <Pencil size={16} />
                      </button>
                      <button 
                        onClick={() => onDelete(t.id)}
                        className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-full transition-all"
                        title="删除"
                      >
                        <Trash2 size={16} />
                      </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
};