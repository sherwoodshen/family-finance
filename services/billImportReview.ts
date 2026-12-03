import { BillDraft, BillReviewItem, BillSession, ParsedBill } from '../billImportTypes';
import { CategoryItem, Member, Transaction } from '../types';
import { v4 as uuidv4, v5 as uuidv5 } from 'uuid';

const categoryRules: [string, RegExp][] = [
  ['咖啡豆', /咖啡豆/],
  ['家庭保洁', /家庭保洁/],
  ['旅游出行', /酒店|民宿|机票|火车票|景区门票|旅游度假/],
  ['交通费', /公交|地铁|打车|网约车|滴滴|高德打车|曹操出行|出租车/],
  ['交通费', /停车费|停车缴费|停车场|停车支付/],
  ['生活缴费', /水费|电费|燃气费|话费充值|宽带缴费/],
  ['固定支出', /物业费|车位管理费|icloud/i],
  ['体育运动', /健身|网球|羽毛球|游泳馆|体育用品/],
  ['美容护肤', /护肤|美容|美妆|化妆品/],
  ['理发', /理发|剪发|美发/],
  ['服装', /服饰|服装|衣裤|优衣库|鞋靴/],
  ['app会员', /软件订阅|视频会员|爱奇艺会员|哔哩哔哩大会员|剪映会员/],
  ['生活娱乐', /电影票|电影院|演出门票|剧本杀|游戏充值/],
  ['日常饮食', /外卖|饿了么|咖啡|星巴克|starbucks|luckin|库迪|cotti|奶茶|买菜|菜市场|盒马|生鲜|便利店|餐饮美食|拉面|米线|快餐|肯德基|麦当劳|coffee|kfc/i],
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

const tagSet = (tags: string[]) => [...new Set(tags.filter(Boolean))].sort();
export const isFriendPay = (item: BillDraft) => /亲友代付/.test(item.providerCategory);

export function omitPendingFriendPay(session: BillSession): BillSession {
  let removed = 0;
  const items = session.items.flatMap(item => {
    if (item.decision !== 'pending') return [item];
    const rows = item.mergedItems ?? [item];
    const remaining = rows.filter(row => !isFriendPay(row));
    removed += rows.length - remaining.length;
    if (remaining.length === rows.length) return [item];
    if (item.mergedItems && item.classificationOrigin === 'manual') {
      return remaining.map(row => ({ ...row, category: item.category, tags: item.tags, classificationOrigin: 'manual' as const }));
    }
    return remaining;
  });
  return removed ? { ...session, items, excluded: { ...session.excluded, friendPay: (session.excluded.friendPay ?? 0) + removed } } : session;
}

export function recordedBillIds(transactions: Transaction[]) {
  return new Set(transactions.flatMap(row => [row.id, ...(row.bill_source_ids ?? [])]));
}

function buildMonthlyReceipts(items: BillReviewItem[], transactions: Transaction[], categories?: CategoryItem[]) {
  const recorded = recordedBillIds(transactions);
  const fingerprints = new Map<string, number>();
  const fingerprint = (item: BillReviewItem) =>
    JSON.stringify([item.type, item.date, item.amountCents, merchantKey(item.merchant || item.description)]);
  for (const item of items) {
    if (item.decision === 'skipped') continue;
    const key = fingerprint(item);
    fingerprints.set(key, (fingerprints.get(key) ?? 0) + 1);
  }
  const groups = new Map<string, { month: string; category: string; tags: string[]; items: BillReviewItem[] }>();
  for (const item of items) {
    if (item.decision !== 'pending' || !item.category || isFriendPay(item) || item.mergedItems || item.reviewIndividually
      || item.classificationConflict || item.type !== 'expense' || item.reviewOnly || item.reviewReason
      || (categories && !categories.some(category => category.type === item.type && category.name === item.category))
      || !Number.isSafeInteger(item.amountCents) || item.amountCents <= 0
      || item.possibleDuplicate || recorded.has(item.id) || fingerprints.get(fingerprint(item)) !== 1
      || !/^\d{4}-(?:0[1-9]|1[0-2])-\d{2}$/.test(item.date)
      || findPossibleBillDuplicate(item, transactions)) continue;
    const month = item.date.slice(0, 7);
    const tags = tagSet(item.tags);
    const key = JSON.stringify([month, item.category, tags]);
    const group = groups.get(key) ?? { month, category: item.category, tags, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].filter(group => group.items.length >= 2);
}

export function mergeMonthlyBillItems(items: BillReviewItem[], transactions: Transaction[], categories?: CategoryItem[]) {
  const byItem = new Map<string, BillReviewItem>();
  for (const group of buildMonthlyReceipts(items, transactions, categories)) {
    const rows = group.items.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
    const [year, month] = group.month.split('-');
    const merged: BillReviewItem = {
      ...rows[0],
      id: uuidv5(rows.map(row => row.id).sort().join(','), 'daabe905-1119-45bf-90d1-41c031999b7e'),
      date: rows[rows.length - 1].date,
      time: '',
      amountCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
      merchant: `${year}年${Number(month)}月 · ${[group.category, ...group.tags].join(' / ')}（${rows.length}笔）`,
      description: ['合并消费明细', ...rows.map(row =>
        `${row.date} ${row.time} · ${(row.merchant || '未知商户').replace(/\s+/g, ' ')}${row.description && row.description !== row.merchant ? ' · ' + row.description.replace(/\s+/g, ' ') : ''} · ¥${(row.amountCents / 100).toFixed(2)}`)].join('\n'),
      category: group.category,
      tags: group.tags,
      classificationOrigin: 'suggested',
      mergedItems: rows,
    };
    for (const row of rows) byItem.set(row.id, merged);
  }
  return byItem.size ? [...new Set(items.map(item => byItem.get(item.id) ?? item))] : items;
}

function learningKey(type: string, merchant: string, product: string) {
  const shop = merchantKey(merchant);
  const goods = merchantKey(product.replace(/\d{5,}/g, ''));
  if (!shop || (!goods && /淘宝|闪购|微信支付|支付宝|拼多多|京东|美团|未知商户/.test(merchant))) return '';
  return JSON.stringify([type, shop, goods === shop ? '' : goods]);
}

function buildLearningIndex(transactions: Transaction[]) {
  const index = new Map<string, Transaction[]>();
  for (const entry of transactions) {
    const rows = entry.bill_source_ids?.length && entry.description.includes('\n合并消费明细\n')
      ? entry.description.split('\n').slice(2).map(line => line.split(' · ').slice(1, -1).join(' · '))
      : [entry.description.replace(timeSuffix, '')];
    for (const row of new Set(rows)) {
      const [merchant, ...product] = row.split(' · ');
      const key = learningKey(entry.type, merchant, product.join(' · '));
      if (!key) continue;
      const matches = index.get(key) ?? [];
      matches.push(entry);
      index.set(key, matches);
    }
  }
  return index;
}

const MILK_TEA_BRANDS = /一点点|1点点|1點點|霸王茶姬|\bchagee\b|coco\s*都可|都可茶饮|喜茶|\bheytea\b|奈雪(?:的茶)?|\bnayuki\b|茶百道|\bchapanda\b|古茗|\bgoodme\b|蜜雪冰城|\bmixue\b|沪上阿姨|茶颜悦色|书亦烧仙草|乐乐茶|\blelecha\b|阿嬷手作|茉莉奶白|爷爷不泡茶|去茶山|茶话弄|茶理宜世|七分甜|益禾堂|甜啦啦|贡茶|桂桂茶|煲珠公|裕莲茶楼|柠季|\blinlee\b|林里(?:手打)?柠檬茶|茉酸奶|卡旺卡|茶乙己|百分茶|眷茶|伏小桃|伏见桃山|大卡司|快乐柠檬|鹿角巷|厝内小眷村|本宫的茶|巡茶|茶救星球|丘大叔|淡马茶坊|东方墨兰|野萃山|马伍旺|椿风|鲜芋仙|\barteasg\b|\bkoi\s*(?:th[eé]|奶茶|茶饮)\b/i;
const COCO_EXCLUDE = /香奈儿|chanel|香水|护肤|美妆|彩妆|壱番屋|壹番屋|咖喱|可可|coconut|椰子水|生椰|酒店|民宿/i;
const MILK_TEA_NON_DRINK = /服装|衣裤|鞋靴|优衣库|连衣裙|外套|毛衣|卫衣|口红|眼影|指甲油/;

function isMilkTeaBill(details: string) {
  if (MILK_TEA_BRANDS.test(details)) return true;
  if (/\bcoco\b/i.test(details) && !COCO_EXCLUDE.test(details)) return true;
  return /奶茶(?!色)/.test(details) && !MILK_TEA_NON_DRINK.test(details);
}

interface PreferredClassification {
  category: string;
  tags: string[];
  requireSubTags?: boolean;
}

function preferredExpenseClassification(draft: BillDraft): PreferredClassification | undefined {
  if (draft.type !== 'expense') return;
  const details = [draft.merchant, draft.description, draft.providerCategory].join(' ').normalize('NFKC');
  const merchant = draft.merchant.normalize('NFKC');
  if (/家庭保洁/.test(details)) return { category: '家庭保洁', tags: [] };
  if (isMilkTeaBill(details)) return { category: '日常饮食', tags: ['奶茶'] };
  if (/江苏交通一卡通有限公司/.test(details)) return { category: '交通费', tags: ['公交卡'], requireSubTags: true };
  if (/\btesla\b|特斯拉/i.test(merchant) && draft.amountCents >= 800 && draft.amountCents <= 1000
    && !/超充|充电|supercharg|停车|保险|保养/i.test(details)) return { category: 'tesla', tags: ['每月会员'], requireSubTags: true };
  if (/哈啰|哈罗|美团|青桔|滴滴|松果|摩拜|小蓝|hello\s*bike/i.test(details)
    && /单车|骑行|共享自行车/.test(details)
    && !/网约车|顺风车|出租车|打车/.test(details)) return { category: '交通费', tags: ['共享单车'], requireSubTags: true };
  if (/\b(?:deep[\s-]*seek|chat[\s-]*gpt|codex|gemini|open[\s-]*ai)\b/i.test(details)
    || (/\bgoogle\b/i.test(merchant) && !/youtube|google\s*(?:cloud|ads|play|one|storage)|云存储|广告/i.test(details))) {
    return { category: 'app会员', tags: ['agent'], requireSubTags: true };
  }
}

export function suggestBillClassification(draft: BillDraft, categories: CategoryItem[], transactions: Transaction[], history = buildLearningIndex(transactions)): Pick<BillReviewItem, 'category' | 'tags' | 'classificationConflict'> {
  const choices = categories.filter(category => category.type === draft.type);
  const preferred = preferredExpenseClassification(draft);
  if (preferred) {
    const choice = choices.find(category => category.name === preferred.category
      && (!preferred.requireSubTags || preferred.tags.every(tag => category.subTags?.includes(tag))));
    if (choice) return { category: choice.name, tags: preferred.tags, classificationConflict: false };
  }
  const details = [draft.merchant, draft.description, draft.providerCategory].join(' ');
  const matches = (history.get(learningKey(draft.type, draft.merchant, draft.description)) ?? []).flatMap(entry => {
    const choice = choices.find(category => category.name === entry.category);
    return choice ? [{ category: choice.name, tags: tagSet((entry.tags ?? []).filter(tag => choice.subTags?.includes(tag))) }] : [];
  });
  const consistent = new Set(matches.map(match => JSON.stringify(match))).size === 1;
  if (consistent) return { ...matches[0], classificationConflict: false };
  const coffee = /咖啡|拿铁|美式|星巴克|starbucks|luckin|库迪|cotti|manner|coffee/i.test(details) && !/咖啡豆/.test(details);
  const groceries = /买菜|菜市场|蔬菜|果蔬|生鲜/.test(draft.description);
  const shopTag = ([['山姆', /山姆|sams\s*club/i], ['盒马', /盒马/], ['奥乐齐', /奥乐齐|\baldi\b/i],
    ['citysuper', /city\s*super/i]] as const).find(([, pattern]) => pattern.test(details))?.[0];
  const prepared = /午餐|晚餐|套餐|盖饭|炒饭|汉堡|炸鸡|烧腊|烤鸭|披萨|便当|粉面|拉面|米线|麦当劳|肯德基/.test(draft.description);
  const delivery = /外卖|饿了么/.test(details) || (/闪购/.test(details) && prepared);
  const parking = /停车|parking/i.test(details) && !/车位管理费|停车管理费/.test(details);
  const ride = /打车|网约车|出租车|滴滴出行|曹操出行|花小猪/.test(details);
  const explicit = draft.type === 'expense' ? (
    /咖啡豆/.test(details) ? ['咖啡豆', []] :
    /icloud/i.test(details) ? ['固定支出', ['icloud']] :
    parking ? ['交通费', ['停车费']] :
    ride ? ['交通费', ['打车']] :
    coffee ? ['日常饮食', ['咖啡']] :
    shopTag || groceries ? ['日常饮食', [...(shopTag ? [shopTag] : []), ...(groceries ? ['买菜'] : [])]] :
    delivery ? ['日常饮食', ['外卖']] : null
  ) as [string, string[]] | null : null;
  const rules = draft.type === 'income' ? incomeRules : categoryRules;
  const suggestion = rules.find(([name, pattern]) => choices.some(c => c.name === name) && pattern.test(details))?.[0];
  const selected = choices.find(c => c.name === explicit?.[0]) ?? choices.find(c => c.name === draft.providerCategory)
    ?? choices.find(c => c.name === suggestion);
  const tags = explicit && selected?.name === explicit[0]
    ? (selected.subTags ?? []).filter(tag => explicit[1].includes(tag))
    : (selected?.subTags ?? []).filter(tag => tag && details.toLowerCase().includes(tag.toLowerCase()));
  return { category: selected?.name ?? '', tags, classificationConflict: matches.length > 0 };
}

export function reorganizePendingBills(session: BillSession, categories: CategoryItem[], transactions: Transaction[]) {
  const recorded = recordedBillIds(transactions);
  const history = buildLearningIndex(transactions);
  const filtered = omitPendingFriendPay(session);
  const items = filtered.items.flatMap(item => {
    if (item.decision !== 'pending') return [item];
    if (recorded.has(item.id)) return [{ ...item, decision: 'duplicate' as const }];
    const groupSelection = !!item.mergedItems && (item.classificationOrigin === 'manual'
      || (!item.classificationOrigin && !!item.category && item.mergedItems.some(row =>
        row.category !== item.category || JSON.stringify(tagSet(row.tags)) !== JSON.stringify(tagSet(item.tags)))));
    return (item.mergedItems ?? [item]).map((row): BillReviewItem => {
      if (recorded.has(row.id)) return { ...row, decision: 'duplicate' };
      const next = { ...row, possibleDuplicate: findPossibleBillDuplicate(row, transactions) };
      if (groupSelection) return { ...next, category: item.category, tags: item.tags, classificationOrigin: 'manual' };
      // Older drafts don't say how they were classified. Keep nonempty selections rather than guessing.
      if (next.reviewOnly || next.reviewReason || next.classificationOrigin === 'manual'
        || (!next.classificationOrigin && (next.category || next.tags.length))) return next;
      return { ...next, ...suggestBillClassification(next, categories, transactions, history), classificationOrigin: 'suggested' };
    });
  });
  return { ...filtered, items: mergeMonthlyBillItems(items, transactions, categories) };
}

export function createBillSession(
  bill: ParsedBill,
  categories: CategoryItem[],
  transactions: Transaction[],
): BillSession {
  const existingIds = recordedBillIds(transactions);
  const history = buildLearningIndex(transactions);

  const items: BillReviewItem[] = [];
  const seen = new Set<string>();
  let repeated = 0;

  for (const draft of bill.drafts) {
    if (seen.has(draft.id)) {
      repeated += 1;
      continue;
    }
    seen.add(draft.id);

    const classification = suggestBillClassification(draft, categories, transactions, history);
    const decision = existingIds.has(draft.id) ? 'duplicate' : 'pending';

    items.push({
      ...draft, ...classification, decision, classificationOrigin: 'suggested',
      possibleDuplicate: decision === 'pending' && findPossibleBillDuplicate(draft, transactions),
    });
  }

  const needsReview = (item: BillReviewItem) => Number(Boolean(item.reviewReason || item.possibleDuplicate || !item.category));
  items.sort((a, b) => needsReview(a) - needsReview(b)
    || `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  return {
    id: uuidv4(), source: bill.source, fileName: bill.fileName, total: bill.total, dateRange: bill.dateRange,
    excluded: bill.excluded, items: mergeMonthlyBillItems(items, transactions, categories), repeated,
  };
}

export function billItemToTransaction(item: BillReviewItem, member: Member): Transaction {
  const merchant = item.merchant.trim();
  const note = item.description.trim();
  const details = [merchant, note === merchant ? '' : note].filter(Boolean).join(item.mergedItems ? '\n' : ' · ') || item.category;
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
    ...(item.mergedItems ? { bill_source_ids: item.mergedItems.map(row => row.id) } : {}),
  };
}
