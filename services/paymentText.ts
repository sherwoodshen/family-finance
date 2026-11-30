export function parsePaymentText(input: string) {
  const lines = input.normalize('NFKC').replace(/[−–—]/g, '-')
    .replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '')
    .replace(/(\d)[ \t]*([.:])[ \t]*(?=\d)/g, '$1$2').split(/\r?\n/)
    .map(line => line.trim()).filter(Boolean);
  const text = lines.join('\n');
  const provider = /财付通|微信支付|微信转账|转账单号|商户全称/.test(text) ? 'wechat'
    : /支付宝|账单分类|账单管理|商品说明/.test(text) ? 'alipay' : null;
  const transfer = /对方已收钱|转账说明|转账\s*-\s*转给/.test(text);
  const status = /退款成功|已退款|退款中|部分退款/.test(text) ? 'refund'
    : /待付款|待支付|支付失败|交易关闭|等待收款/.test(text) ? 'unpaid'
    : transfer ? 'transfer' : /支付成功|付款成功|交易成功/.test(text) ? 'paid' : 'unknown';

  const money = '(?:-\\s*)?(?:[¥￥]\\s*)?(\\d{1,9}(?:,\\d{3})*(?:\\.\\d{1,2})?)';
  const labeled = new RegExp(`^(?:实付金额|实付款|实际支付|付款金额|支付金额)\\s*:?\\s*${money}\\s*元?$`);
  const headline = new RegExp(`^(?=[-¥￥]|.*\\.\\d{2}(?:\\s*元)?$)${money}\\s*元?$`);
  const candidates = (pattern: RegExp) => lines.flatMap(line => {
    const match = line.match(pattern);
    return match ? [{ line, amount: Number(match[1].replace(/,/g, '')) }] : [];
  });
  const explicit = candidates(labeled);
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^(实付金额|实付款|实际支付|付款金额|支付金额):?$/.test(lines[i])) continue;
    const match = lines[i + 1].match(new RegExp(`^${money}\\s*元?$`));
    if (match) explicit.push({ line: lines[i + 1], amount: Number(match[1].replace(/,/g, '')) });
  }
  const amounts = explicit.length ? explicit : candidates(headline);
  const distinct = [...new Set(amounts.map(item => item.amount))];
  const amount = distinct.length === 1 && distinct[0] > 0 ? distinct[0] : null;

  const timestampPattern = String.raw`(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*日?(?:[ \t\n]*(\d{1,2}):(\d{2})(?::(\d{2}))?)?`;
  const labeledTime = new RegExp(`(?:${transfer ? '转账时间' : '支付时间|付款时间|转账时间|交易时间'})\\s*:?\\s*${timestampPattern}`);
  const dates = [...text.matchAll(new RegExp(timestampPattern, 'g'))];
  const timestamp = text.match(labeledTime) ?? (dates.length === 1 ? dates[0] : null);
  const pad = (n: string) => n.padStart(2, '0');
  const possibleDate = timestamp ? `${timestamp[1]}-${pad(timestamp[2])}-${pad(timestamp[3])}` : null;
  const calendar = possibleDate ? new Date(`${possibleDate}T00:00:00Z`) : null;
  const date = calendar && Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0, 10) === possibleDate ? possibleDate : null;
  const time = date && timestamp?.[4] && Number(timestamp[4]) < 24 && Number(timestamp[5]) < 60 && Number(timestamp[6] ?? 0) < 60
    ? `${pad(timestamp[4])}:${timestamp[5]}${timestamp[6] ? `:${timestamp[6]}` : ''}` : null;

  const title = amounts.length ? lines[lines.indexOf(amounts[0].line) - 1] : undefined;
  const merchant = title && /[\p{L}]/u.test(title) && !/^(?:账单(?:详情)?|支付成功|付款成功|交易成功|支付时间|当前状态)$/.test(title)
    ? title.replace(/^(?:扫二维码付款\s*-\s*给|转账\s*-\s*转给)/, '').slice(0, 100) : null;
  const details = text.match(/商品说明\s*:?\s*([^\n]+)/)?.[1] ?? '';
  const classification = `${merchant ?? ''} ${details}`;
  const takeout = /外卖订单/.test(text);
  const category = transfer ? null : takeout || /外卖|咖啡|coffee|汉堡|肯德基|拉面|\bKFC\b/i.test(classification) || /\bKFC_PRE_/i.test(text) ? '日常饮食'
    : /酒店旅游/.test(text) && /流量卡|电话卡/.test(text) ? '旅游出行' : null;
  const tags = category === '日常饮食' && (takeout || /外卖/.test(details)) ? ['外卖'] : [];

  return { provider, status, amount, date, time, merchant, category, tags };
}
