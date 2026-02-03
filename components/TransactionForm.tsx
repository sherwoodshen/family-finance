import React, { useState } from 'react';
import { TransactionType, Transaction, CategoryItem } from '../types';
import { Plus, Minus, Calendar, Tag, FileText, DollarSign, Hash, X } from 'lucide-react';
import { GlassCard } from './GlassCard';

interface TransactionFormProps {
  categories: CategoryItem[];
  initialData?: Transaction;
  onSubmit: (transaction: Omit<Transaction, 'id' | 'userId' | 'userName'>) => void;
  onAddCategoryTag: (category: string, type: TransactionType, tag: string) => void;
  onClose: () => void;
}

export const TransactionForm: React.FC<TransactionFormProps> = ({ categories, initialData, onSubmit, onAddCategoryTag, onClose }) => {
  const [type, setType] = useState<TransactionType>(initialData?.type || 'expense');
  const [amount, setAmount] = useState(initialData?.amount.toString() || '');
  const [date, setDate] = useState(initialData?.date || new Date().toISOString().split('T')[0]);
  
  // Filter categories based on type
  const availableCategories = categories.filter(c => c.type === type);
  
  const [category, setCategory] = useState(() => {
    if (initialData && initialData.type === type) return initialData.category;
    return availableCategories.length > 0 ? availableCategories[0].name : '';
  });
  
  const [description, setDescription] = useState(initialData?.description || '');
  
  // Tags logic
  const [currentTag, setCurrentTag] = useState('');
  const [tags, setTags] = useState<string[]>(initialData?.tags || []);

  // Update category when type changes
  React.useEffect(() => {
    const cats = categories.filter(c => c.type === type);
    if (cats.length > 0) {
        // If current category is not valid for this type, default to first available
        if (!cats.some(c => c.name === category)) {
            setCategory(cats[0].name);
        }
    } else {
        setCategory('');
    }
  }, [type, categories]);

  // Find current category object to access its subTags
  const currentCategoryObj = categories.find(c => c.name === category && c.type === type);

  const handleAddTag = (e: React.KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ' ') && currentTag.trim()) {
      e.preventDefault();
      const val = currentTag.trim();
      if (!tags.includes(val)) {
        setTags([...tags, val]);
        // Also add to category persistence
        onAddCategoryTag(category, type, val);
      }
      setCurrentTag('');
    }
  };

  const removeTag = (tag: string) => {
    setTags(tags.filter(t => t !== tag));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || isNaN(Number(amount))) return;

    onSubmit({
      date,
      amount: Number(amount),
      type,
      category,
      description: description || category,
      tags
    });
    onClose();
  };

  const title = initialData ? "编辑账目" : "记一笔";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4">
      <GlassCard className="w-full max-w-md bg-white/80" title={title}>
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Type Toggle */}
          <div className="flex bg-gray-100/50 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setType('expense')}
              className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 font-medium transition-all ${
                type === 'expense' ? 'bg-red-100 text-red-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Minus size={18} /> 支出
            </button>
            <button
              type="button"
              onClick={() => setType('income')}
              className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 font-medium transition-all ${
                type === 'income' ? 'bg-green-100 text-green-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Plus size={18} /> 收入
            </button>
          </div>

          {/* Amount */}
          <div className="relative">
            <DollarSign className="absolute left-3 top-3 text-gray-500" size={20} />
            <input
              type="number"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-white/50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-300 outline-none text-2xl font-bold text-gray-800"
              required
              autoFocus
            />
          </div>

          {/* Category */}
          <div className="relative">
             <Tag className="absolute left-3 top-3.5 text-gray-500" size={18} />
             <select
               value={category}
               onChange={(e) => setCategory(e.target.value)}
               className="w-full pl-10 pr-4 py-3 bg-white/50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-300 outline-none appearance-none"
             >
               {availableCategories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
             </select>
          </div>

          {/* Tags */}
          <div className="relative">
             <Hash className="absolute left-3 top-3.5 text-gray-500" size={18} />
             <input
               type="text"
               placeholder="添加标签 (按回车确认)"
               value={currentTag}
               onChange={(e) => setCurrentTag(e.target.value)}
               onKeyDown={handleAddTag}
               className="w-full pl-10 pr-4 py-3 bg-white/50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-300 outline-none"
             />
             
             {/* Selected Tags */}
             {tags.length > 0 && (
               <div className="flex flex-wrap gap-2 mt-2 px-1">
                 {tags.map(tag => (
                   <span key={tag} className="bg-indigo-100 text-indigo-700 text-xs px-2 py-1 rounded-full flex items-center gap-1">
                     #{tag}
                     <button type="button" onClick={() => removeTag(tag)} className="hover:text-indigo-900"><X size={12}/></button>
                   </span>
                 ))}
               </div>
             )}

             {/* Available/Suggested Tags from Category */}
             {currentCategoryObj?.subTags && currentCategoryObj.subTags.length > 0 && (
                 <div className="mt-3 px-1">
                    <p className="text-[10px] text-gray-400 mb-1.5 ml-1">常用标签:</p>
                    <div className="flex flex-wrap gap-2">
                        {currentCategoryObj.subTags.filter(t => !tags.includes(t)).map(tag => (
                             <button
                                key={tag}
                                type="button"
                                onClick={() => {
                                    setTags([...tags, tag]);
                                }}
                                className="text-xs px-2.5 py-1 rounded-full bg-white border border-gray-200 text-gray-600 hover:border-indigo-300 hover:text-indigo-600 transition-all"
                             >
                                #{tag}
                             </button>
                        ))}
                         {currentCategoryObj.subTags.filter(t => !tags.includes(t)).length === 0 && (
                            <span className="text-[10px] text-gray-300 italic pl-1">暂无更多标签</span>
                         )}
                    </div>
                 </div>
             )}
          </div>

          {/* Date */}
          <div className="relative">
            <Calendar className="absolute left-3 top-3.5 text-gray-500" size={18} />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-white/50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-300 outline-none"
              required
            />
          </div>

          {/* Description */}
           <div className="relative">
            <FileText className="absolute left-3 top-3.5 text-gray-500" size={18} />
            <input
              type="text"
              placeholder="备注 (可选)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-white/50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-300 outline-none"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 bg-gray-200/50 hover:bg-gray-300/50 text-gray-700 rounded-xl font-medium transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-medium transition-colors shadow-lg shadow-indigo-500/30"
            >
              {initialData ? '更新' : '保存'}
            </button>
          </div>
        </form>
      </GlassCard>
    </div>
  );
};