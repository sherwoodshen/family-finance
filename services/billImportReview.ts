import { BillDraft, BillReviewItem, BillSession, ParsedBill } from '../billImportTypes';
import { CategoryItem, Member, Transaction } from '../types';
import { v4 as uuidv4 } from 'uuid';

const categoryRules: [string, RegExp][] = [
  ['咖啡豆', /咖啡豆/],
  ['旅游出行', /酒店|民宿|机票|火车票|景区门票|旅游度假/],
  ['交通费', /公交|地铁|打车|网约车|滴滴|高德打车|曹操出行|出租车/],
  ['生活缴费', /水费|电费|燃气费|话费充值|宽带缴费/],
  ['固定支出', /物业费|车位管理费/],
  ['体育运动', /健身|网球|羽毛球|游泳馆|体育用品/],
  ['美容护肤', /护肤|美容|美妆|化妆品/],
  ['理发', /理发|剪发|美发/],
  ['服装', /服饰|服装|衣裤|优衣库|鞋靴/],
  ['app会员', /软件订阅|视频会员|爱奇艺会员|哔哩哔哩大会员|剪映会员/],
  ['生活娱乐', /电影票|电影院|演出门票|剧本杀|游戏充值/],
  ['日常饮食', /外卖|咖啡|奶茶|买菜|菜市场|盒马|生鲜|便利店|餐饮美食|拉面|米线|快餐|肯德基|麦当劳|coffee|kfc/i],
  ['外食餐饮', /餐厅|饭店|火锅|烧烤|堂食/],
  ['生活杂物', /家居日用|日用百货|生活用品/],
];

const incomeRules: [string, RegExp][] = [
  ['奖金', /奖金|年终奖/], ['工资', /工资|薪资|薪酬|代发工资/],
  ['投资', /分红|利息|理财收益/], ['兼职', /兼职|稿费|劳务报酬/], ['礼金', /礼金|红包/],
];

const timeSuffix = /\s+·\s+(\d{2}:\d{2}(?::\d{2})?)$/;

function merchantKey(label: string) {
  return label.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function recordedMerchant(description: string) {
  return merchantKey(description.split(' · ', 1)[0]);
}

function minutes(clock: string) {
  const [hour, minute, second = 0] = clock.split(':').map(Number);
  return hour * 60 + minute + second / 60;
}

export function findPossibleBillDuplicate(item: BillDraft, transactions: Transaction[]) {
  const merchant = merchantKey(item.merchant || item.description);
  if (!merchant) return false;

  return transactions.some(transaction => {
    if (transaction.id === item.id || transaction.type !== item.type
      || Math.round(transaction.amount * 100) !== item.amountCents) return false;

    const otherMerchant = recordedMerchant(transaction.description);
    if (!otherMerchant) return false;
    const exactName = merchant === otherMerchant;
    const similarName = Math.min(merchant.length, otherMerchant.length) >= 3
      && (merchant.includes(otherMerchant) || otherMerchant.includes(merchant));
    if (!exactName && !similarName) return false;

    if (transaction.date !== item.date) {
      const days = Math.abs(Date.parse(item.date) - Date.parse(transaction.date)) / 86_400_000;
      return item.source === 'bank' && exactName && days === 1;
    }

    const otherTime = transaction.description.match(timeSuffix)?.[1];
    return item.source === 'bank' || !otherTime || !item.time || Math.abs(minutes(item.time) - minutes(otherTime)) <= 15;
  });
}

export function suggestBillClassification(draft: BillDraft, categories: CategoryItem[], transactions: Transaction[]) {
  const choices = categories.filter(category => category.type === draft.type);
  const details = [draft.merchant, draft.description, draft.providerCategory].join(' ');
  const merchant = merchantKey(draft.merchant);
  const previous = merchant ? transactions.reduce<Transaction | undefined>((latest, entry) =>
    entry.type === draft.type && (!latest || entry.date >= latest.date)
      && recordedMerchant(entry.description) === merchant && choices.some(c => c.name === entry.category)
      ? entry : latest, undefined) : undefined;
  const rules = draft.type === 'income' ? incomeRules : categoryRules;
  const suggestion = rules.find(([name, pattern]) => choices.some(c => c.name === name) && pattern.test(details))?.[0];
  const category = previous?.category || choices.find(c => c.name === draft.providerCategory)?.name || suggestion || '';
  const tagText = /coffee/i.test(details) ? details + ' 咖啡' : details;
  const tags = (choices.find(c => c.name === category)?.subTags ?? [])
    .filter(tag => tag && (tagText.includes(tag) || previous?.tags?.includes(tag)));
  return { category, tags };
}

export function createBillSession(
  bill: ParsedBill,
  categories: CategoryItem[],
  transactions: Transaction[],
): BillSession {
  const existingIds = new Set(transactions.map(transaction => transaction.id));

  const items: BillReviewItem[] = [];
  const seen = new Set<string>();
  let repeated = 0;

  for (const draft of bill.drafts) {
    if (seen.has(draft.id)) {
      repeated += 1;
      continue;
    }
    seen.add(draft.id);

    const { category, tags } = suggestBillClassification(draft, categories, transactions);
    const decision = existingIds.has(draft.id) ? 'duplicate' : 'pending';

    items.push({
      ...draft, category, tags, decision,
      possibleDuplicate: decision === 'pending' && findPossibleBillDuplicate(draft, transactions),
    });
  }

  const needsReview = (item: BillReviewItem) => Number(Boolean(item.reviewReason || item.possibleDuplicate || !item.category));
  items.sort((a, b) => needsReview(a) - needsReview(b)
    || `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  return {
    id: uuidv4(), source: bill.source, fileName: bill.fileName, total: bill.total, dateRange: bill.dateRange,
    excluded: bill.excluded, items, repeated,
  };
}

export function billItemToTransaction(item: BillReviewItem, member: Member): Transaction {
  const merchant = item.merchant.trim();
  const note = item.description.trim();
  const details = [merchant, note === merchant ? '' : note].filter(Boolean).join(' · ') || item.category;
  return {
    id: item.id,
    type: item.type,
    amount: item.amountCents / 100,
    date: item.date,
    category: item.category,
    description: item.time ? `${details} · ${item.time}` : details,
    tags: item.tags,
    userId: member.id,
    userName: member.name,
  };
}
