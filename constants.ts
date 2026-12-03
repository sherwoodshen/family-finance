import { Budget, CategoryItem } from './types';

export const DEFAULT_EXPENSE_CATEGORIES: string[] = [
  '服装', '外食餐饮', '生活娱乐', '奢侈品', '旅游出行', 
  '日常饮食', '家庭保洁', '美容护肤', '体育运动', '生活杂物', 'tesla', 
  '生活缴费', '交通费', 'app会员', '咖啡豆', '理发', 
  '送礼', '固定支出', '主人私房钱', '荣荣私房钱', '家庭聚餐'
];

export const DEFAULT_INCOME_CATEGORIES: string[] = [
  '工资', '奖金', '投资', '兼职', '礼金', '其他'
];

const CATEGORY_DEFAULT_TAGS: Record<string, string[]> = {
  '固定支出': ['物业费', '车位管理费', 'icloud', '特斯拉媒体费'],
  '生活缴费': ['水费', '电费', '燃气费', '话费'],
  '交通费': ['公交卡', '打车', '共享单车'],
  'tesla': ['车辆保险', '车辆保养', '违章罚款', '每月会员'],
  'app会员': ['剪映', 'agent'],
  '体育运动': ['健身房', '网球'],
  '生活娱乐': ['按摩spa', '盲盒'],
  '生活杂物': ['情趣用品', '香薰'],
  '日常饮食': ['外卖', '买菜', '三文鱼', '奶茶'],
  '外食餐饮': ['omakase', '高级餐'],
  '服装': ['主人', '荣荣'],
  '奢侈品': ['首饰', '包包'],
  '旅游出行': ['交通', '住宿', '饮食', '娱乐项目'],
  '送礼': ['父母', '其他亲戚'],
  '家庭聚餐': []
};

// Initial seed data for categories
export const INITIAL_CATEGORIES: CategoryItem[] = [
  ...DEFAULT_EXPENSE_CATEGORIES.map(name => ({ 
    id: name, 
    name, 
    type: 'expense' as const, 
    isDefault: true, 
    subTags: CATEGORY_DEFAULT_TAGS[name] || []
  })),
  ...DEFAULT_INCOME_CATEGORIES.map(name => ({ 
    id: name, 
    name, 
    type: 'income' as const, 
    isDefault: true,
    subTags: []
  })),
];

export const DEFAULT_BUDGETS: Budget[] = [
  { 
    category: '服装', 
    limit: 23500, 
    description: '荣荣今年预算大衣15000、丑衣服3500、淘宝2000，沈鸿今年购衣3000预算' 
  },
  { 
    category: '外食餐饮', 
    limit: 5800, 
    description: 'omakase1400*3次，高级餐饮类似新荣记800*2次' 
  },
  { 
    category: '生活娱乐', 
    limit: 5000, 
    description: '包含按摩足疗约10次及盲盒等玩具' 
  },
  { 
    category: '奢侈品', 
    limit: 45000, 
    description: '含首饰及包包' 
  },
  { 
    category: '旅游出行', 
    limit: 55000, 
    description: '交通费、酒店、出行餐饮及娱乐项目（包含国内项目）' 
  },
  { 
    category: '日常饮食', 
    limit: 30000, 
    description: '每月2500元可用于点外卖、三文鱼及买菜（含肉）' 
  },
  { 
    category: '美容护肤', 
    limit: 10000, 
    description: '美容护肤上限，除非出发去韩国，可适当增加' 
  },
  { 
    category: '体育运动', 
    limit: 5000, 
    description: '健身房3000元，剩余为其他如网球' 
  },
  { 
    category: '生活杂物', 
    limit: 3000, 
    description: '包含情趣用品、一次性餐具、节日布置等家庭杂物' 
  },
  { 
    category: 'tesla', 
    limit: 6000, 
    description: '保险4500元，保养维修及罚单' 
  },
  { 
    category: '生活缴费', 
    limit: 7700, 
    description: '电费3400元、水费300元、燃气费2800元、话费1200元' 
  },
  { 
    category: '交通费', 
    limit: 3000, 
    description: '每月250元，可用于打车及公交卡' 
  },
  { 
    category: 'app会员', 
    limit: 500, 
    description: '剪映、视频会员' 
  },
  { 
    category: '咖啡豆', 
    limit: 1700,
    description: ''
  },
  { 
    category: '理发', 
    limit: 500,
    description: ''
  },
  { 
    category: '送礼', 
    limit: 26000,
    description: ''
  },
  { 
    category: '固定支出', 
    limit: 4476, 
    description: '物业费2580元、车位管理费960元、icloud68*12月、特斯拉媒体费10*12月' 
  },
  { 
    category: '主人私房钱', 
    limit: 5000, 
    description: '主人个人自由支配资金' 
  },
  { 
    category: '荣荣私房钱', 
    limit: 5000, 
    description: '荣荣个人自由支配资金' 
  },
];

export const STORAGE_KEYS = {
  TRANSACTIONS: 'whf_transactions',
  BUDGETS: 'whf_budgets',
  MEMBERS: 'whf_members',
  CATEGORIES: 'whf_categories',
  LAST_USER_ID: 'whf_last_user_id',
};
