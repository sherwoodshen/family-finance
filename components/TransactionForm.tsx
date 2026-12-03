import React, { useRef, useState } from 'react';
import { TransactionType, Transaction, CategoryItem } from '../types';
import { Plus, Minus, Calendar, Tag, FileText, DollarSign, Hash, X } from 'lucide-react';
import { GlassCard } from './GlassCard';
import { recognizePaymentImage } from '../services/paymentOcr';

interface TransactionFormProps {
  entryMode?: 'manual' | 'image';
  categories: CategoryItem[];
  initialData?: Transaction;
  onSubmit: (transaction: Omit<Transaction, 'id' | 'userId' | 'userName'>) => Promise<void>;
  onAddCategoryTag: (category: string, type: TransactionType, tag: string) => void;
  onClose: () => void;
}

export const TransactionForm: React.FC<TransactionFormProps> = ({ entryMode = 'manual', categories, initialData, onSubmit, onAddCategoryTag, onClose }) => {
  const [type, setType] = useState<TransactionType>(initialData?.type || 'expense');
  const [amount, setAmount] = useState(initialData?.amount.toString() || '');
  const [date, setDate] = useState(initialData?.date || new Date().toISOString().split('T')[0]);
  
  // Filter categories based on type
  const availableCategories = categories.filter(c => c.type === type);
  const retiredCategory = initialData?.type === type && !availableCategories.some(c => c.name === initialData.category)
    ? initialData.category : '';
  
  const [category, setCategory] = useState(() => {
    if (initialData && initialData.type === type) return initialData.category;
    return availableCategories.length > 0 ? availableCategories[0].name : '';
  });
  
  const [description, setDescription] = useState(initialData?.description || '');
  const [paymentTime, setPaymentTime] = useState('');
  const [recognizing, setRecognizing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  
  // Tags logic
  const [currentTag, setCurrentTag] = useState('');
  const [tags, setTags] = useState<string[]>(initialData?.tags || []);

  // Update category when type changes
  React.useEffect(() => {
    if (retiredCategory && category === retiredCategory) return;
    const cats = categories.filter(c => c.type === type);
    if (cats.length > 0) {
        // If current category is not valid for this type, default to first available
        if (category && !cats.some(c => c.name === category)) {
            setCategory(cats[0].name);
        }
    } else {
        setCategory('');
    }
  }, [type, categories, retiredCategory]);

  // Find current category object to access its subTags
  const currentCategoryObj = categories.find(c => c.name === category && c.type === type);

  const handleAddTag = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
    }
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

  const handleScreenshot = async (file: File) => {
    setRecognizing(true);
    try {
      const draft = await recognizePaymentImage(file, setMessage);
      if (draft.status === 'refund' || draft.status === 'unpaid') {
        setMessage('这是退款或未完成的交易，未填入支出表单。');
        return;
      }
      setType('expense');
      setAmount(draft.amount?.toFixed(2) ?? '');
      setDate(draft.date ?? '');
      setPaymentTime(draft.time ?? '');
      setDescription(draft.merchant ?? '');
      const match = categories.find(c => c.type === 'expense' && c.name === draft.category);
      setCategory(match?.name ?? '');
      setTags(draft.tags.filter(tag => match?.subTags?.includes(tag)));
      setMessage(draft.status === 'transfer' ? '这是个人转账，请先确认是否应计入支出。' :
        '请核对识别结果，补齐空白字段后再入账。');
    } catch {
      setMessage('无法识别这张截图，请重试或手动填写。');
    } finally {
      setRecognizing(false);
    }
  };

  const submitForm = async () => {
    if (!formRef.current?.reportValidity()) return;
    if (saving || recognizing || !date || !category || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return;
    setSaving(true);
    try {
      await onSubmit({
        date, amount: Number(amount), type, category, tags,
        description: paymentTime ? `${description || category} · ${paymentTime}` : description || category,
      });
      onClose();
    } catch {
      setMessage('保存失败，填写内容已保留。请重试。');
    } finally {
      setSaving(false);
    }
  };

  const title = initialData ? "编辑账目" : entryMode === 'image' ? "截图记账" : "记一笔";

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="ledger-entry fixed inset-0 z-50 overflow-y-auto bg-black/45 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <GlassCard className="mx-auto w-full max-w-md bg-[#fffefb]" title={title}>
        <form
          ref={formRef}
          onSubmit={(e) => { e.preventDefault(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
              e.preventDefault();
            }
          }}
          className="space-y-4"
        >
          {!initialData && (
            <div className="border-b border-[#e6dfd3] pb-4">
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleScreenshot(file);
              }} />
              <button type="button" disabled={recognizing || saving} onClick={() => fileInput.current?.click()}
                className="min-h-12 w-full rounded-xl bg-[#faeae2] px-4 py-3 font-medium text-[#c85a32] disabled:opacity-60">
                {recognizing ? '正在识别截图…' : '选择微信或支付宝账单截图'}
              </button>
            </div>
          )}
          {message && <p role="status" className="text-sm text-[#7b6f63]">{message}</p>}
          {/* Type Toggle */}
          <div className="flex bg-[#f2ece2] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setType('expense')}
              className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 font-medium transition-all ${
                type === 'expense' ? 'bg-[#fffefb] text-[#c85a32] shadow-sm' : 'text-[#7b6f63] hover:text-[#2c241e]'
              }`}
            >
              <Minus size={18} /> 支出
            </button>
            <button
              type="button"
              onClick={() => setType('income')}
              className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 font-medium transition-all ${
                type === 'income' ? 'bg-[#fffefb] text-[#4a7c59] shadow-sm' : 'text-[#7b6f63] hover:text-[#2c241e]'
              }`}
            >
              <Plus size={18} /> 收入
            </button>
          </div>

          {/* Amount */}
          <div className="relative">
            <DollarSign className="absolute left-3 top-3 text-[#7b6f63]" size={20} />
            <input
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-[#faf7f2] border border-[#e6dfd3] rounded-xl focus:ring-2 focus:ring-[#c85a32]/35 outline-none text-2xl font-bold text-[#2c241e]"
              required
            />
          </div>

          {/* Category */}
          <div className="relative">
             <Tag className="absolute left-3 top-3.5 text-[#7b6f63]" size={18} />
             <select
               value={category}
               required
               onChange={(e) => setCategory(e.target.value)}
               className="w-full pl-10 pr-4 py-3 bg-[#faf7f2] border border-[#e6dfd3] rounded-xl focus:ring-2 focus:ring-[#c85a32]/35 outline-none appearance-none text-[#2c241e]"
             >
               <option value="">选择分类</option>
               {retiredCategory && <option value={retiredCategory}>{retiredCategory}（已移除）</option>}
               {availableCategories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
             </select>
          </div>

          {/* Tags */}
          <div className="relative">
             <Hash className="absolute left-3 top-3.5 text-[#7b6f63]" size={18} />
             <input
               type="text"
               placeholder="添加标签 (按回车确认)"
               value={currentTag}
               onChange={(e) => setCurrentTag(e.target.value)}
               onKeyDown={handleAddTag}
               className="w-full pl-10 pr-4 py-3 bg-[#faf7f2] border border-[#e6dfd3] rounded-xl focus:ring-2 focus:ring-[#c85a32]/35 outline-none text-[#2c241e]"
             />
             
             {/* Selected Tags */}
             {tags.length > 0 && (
               <div className="flex flex-wrap gap-2 mt-2 px-1">
                 {tags.map(tag => (
                   <span key={tag} className="bg-[#faeae2] text-[#c85a32] font-medium text-xs px-2.5 py-1 rounded-full flex items-center gap-1">
                     #{tag}
                     <button type="button" onClick={() => removeTag(tag)} className="hover:text-[#9e3d21]"><X size={12}/></button>
                   </span>
                 ))}
               </div>
             )}

             {/* Available/Suggested Tags from Category */}
             {currentCategoryObj?.subTags && currentCategoryObj.subTags.length > 0 && (
                 <div className="mt-3 px-1">
                    <p className="text-[10px] text-[#7b6f63] mb-1.5 ml-1">常用标签:</p>
                    <div className="flex flex-wrap gap-2">
                        {currentCategoryObj.subTags.filter(t => !tags.includes(t)).map(tag => (
                             <button
                                key={tag}
                                type="button"
                                onClick={() => {
                                    setTags([...tags, tag]);
                                }}
                                className="text-xs px-2.5 py-1 rounded-full bg-[#faf7f2] border border-[#e6dfd3] text-[#7b6f63] hover:border-[#c85a32] hover:text-[#c85a32] transition-all"
                             >
                                #{tag}
                             </button>
                        ))}
                         {currentCategoryObj.subTags.filter(t => !tags.includes(t)).length === 0 && (
                            <span className="text-[10px] text-[#7b6f63]/70 italic pl-1">暂无更多标签</span>
                         )}
                    </div>
                 </div>
             )}
          </div>

          {/* Date */}
          <div className="relative">
            <Calendar className="absolute left-3 top-3.5 text-[#7b6f63]" size={18} />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-[#faf7f2] border border-[#e6dfd3] rounded-xl focus:ring-2 focus:ring-[#c85a32]/35 outline-none text-[#2c241e]"
              required
            />
          </div>

          {/* Description */}
          {!initialData && <label className="flex items-center justify-between gap-3 text-sm text-[#7b6f63]">
            交易时间（可选）
            <input type="time" step="1" value={paymentTime} onChange={e => setPaymentTime(e.target.value)}
              className="min-h-11 rounded-xl border border-[#e6dfd3] bg-[#faf7f2] px-3 text-base text-[#2c241e]" />
          </label>}
           <div className="relative">
            <FileText className="absolute left-3 top-3.5 text-[#7b6f63]" size={18} />
            <input
              type="text"
              placeholder="备注 (可选)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-[#faf7f2] border border-[#e6dfd3] rounded-xl focus:ring-2 focus:ring-[#c85a32]/35 outline-none text-[#2c241e]"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={recognizing || saving}
              className="flex-1 py-3 bg-[#f2ece2] hover:bg-[#e8e0d2] text-[#2c241e] rounded-xl font-medium transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void submitForm()}
              disabled={recognizing || saving}
              className="flex-1 py-3 bg-[#243d30] hover:bg-[#182b21] text-[#fffefb] rounded-xl font-medium transition-colors shadow-md"
            >
              {saving ? '保存中…' : initialData ? '更新' : '确认入账'}
            </button>
          </div>
        </form>
      </GlassCard>
    </div>
  );
};
