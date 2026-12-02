import * as XLSX from 'xlsx';
import { v5 as uuidv5 } from 'uuid';
import type { BankBillMapping, BankBillTable, BillDraft, BillReadResult, BillSource, ParsedBill } from '../billImportTypes';

const BILL_NAMESPACE = '43f00695-c373-478c-966d-3e18cea33c21';
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_WORKBOOK_BYTES = 64 * 1024 * 1024;
const MAX_ROWS = 25_000;
const MAX_COLUMNS = 128;
const HEADER_SEARCH_ROWS = 100;

type Cell = BankBillTable['rows'][number][number];
type Row = Cell[];
type Timestamp = Pick<BillDraft, 'date' | 'time'>;

const field = (value?: Cell): string => value == null ? '' : String(value).trim();
const headerName = (value?: Cell) => field(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const displayText = (value?: Cell) => /^[/-]$/.test(field(value)) ? '' : field(value);
const stableId = (...parts: (string | number)[]) => uuidv5(JSON.stringify(parts), BILL_NAMESPACE);
const pad = (value: string | number) => String(value).padStart(2, '0');

function amountInCents(value?: Cell): number | null {
  if (typeof value === 'number') {
    const cents = Math.round(value * 100);
    return Number.isSafeInteger(cents) && Math.abs(cents - value * 100) < 0.0001 ? cents : null;
  }

  const plain = field(value).normalize('NFKC').replace(/−/g, '-').replace(/\s+/g, '')
    .replace(/(?:人民币|CNY|RMB|¥|元)/gi, '');
  const match = plain.match(/^([+-]?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[2].replace(/,/g, '')) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? (match[1] === '-' ? -cents : cents) : null;
}

function parseTimestamp(value?: Cell): Timestamp | null {
  if (typeof value === 'number' && value > 0 && value <= 2_958_465) {
    const parts = XLSX.SSF.parse_date_code(value);
    if (!parts) return null;
    return makeTimestamp(String(parts.y), parts.m, parts.d, value % 1 !== 0 ? parts.H : undefined, parts.M, parts.S);
  }

  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? parseTimestamp(value.toISOString().slice(0, 19)) : null;
  }

  const text = field(value).normalize('NFKC');
  const parts = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
    ?? text.match(/^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?$/);

  return parts ? makeTimestamp(parts[1], parts[2], parts[3], parts[4], parts[5], parts[6]) : null;
}

function makeTimestamp(year: string, month: string | number, day: string | number, hour?: string | number, minute?: string | number, second?: string | number): Timestamp | null {
  const date = `${year}-${pad(month)}-${pad(day)}`;
  const calendar = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== date) return null;
  if (hour == null) return { date, time: '' };
  if (Number(hour) >= 24 || Number(minute) >= 60 || Number(second) >= 60) return null;
  return { date, time: `${pad(hour)}:${pad(minute ?? 0)}:${pad(second ?? 0)}` };
}

function readWorkbook(content: ArrayBuffer | string): Row[][] {
  const workbook = XLSX.read(content, {
    type: typeof content === 'string' ? 'string' : 'array',
    raw: true,
    cellDates: false,
    cellNF: true,
    sheetRows: MAX_ROWS + 1,
  });
  const date1904 = workbook.Workbook?.WBProps?.date1904 === true;

  return workbook.SheetNames.map(name => {
    const sheet = workbook.Sheets[name];
    if (!sheet['!ref']) return [];
    const range = XLSX.utils.decode_range(sheet['!ref']);
    if (range.e.r >= MAX_ROWS || range.e.c >= MAX_COLUMNS) {
      throw new Error('账单表格太大，请按月份拆分并保留交易明细列后再试。');
    }
    const rows = XLSX.utils.sheet_to_json<Row>(sheet, { header: 1, defval: null, raw: true, blankrows: true, UTC: true });

    // Excel timestamps are timezone-free wall-clock values. Decode them without browser timezone conversion.
    rows.forEach((row, rowIndex) => row.forEach((value, columnIndex) => {
      if (typeof value !== 'number' && !(value instanceof Date)) return;
      const cell = sheet[XLSX.utils.encode_cell({ r: rowIndex + range.s.r, c: columnIndex + range.s.c })];
      if (typeof cell?.v !== 'number' || !cell.z || !XLSX.SSF.is_date(cell.z)) return;
      const parts = XLSX.SSF.parse_date_code(cell.v, { date1904 });
      if (!parts) return;
      const timestamp = makeTimestamp(String(parts.y), parts.m, parts.d, /[hs]/i.test(cell.z) ? parts.H : undefined, parts.M, parts.S);
      if (timestamp) row[columnIndex] = timestamp.time ? `${timestamp.date} ${timestamp.time}` : timestamp.date;
    }));
    return rows;
  });
}

function decodeCsv(content: ArrayBuffer | Uint8Array): string {
  const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('gb18030', { fatal: true }).decode(bytes);
  }
}

const DATE_HEADERS = ['交易时间', '交易日期', '付款时间', '交易创建时间', '日期', '记账日期', '入账日期', '发生日期', 'date', 'datetime'];
const AMOUNT_HEADERS = ['金额', '金额(元)', '交易金额', '交易金额(元)', '发生额', '收支金额', '账单金额', 'amount'];
const DIRECTION_HEADERS = ['收/支', '收支', '收支方向', '借贷方向', '收付标志', '借贷标志', 'direction'];
const DESCRIPTION_HEADERS = ['摘要', '交易摘要', '交易描述', '交易说明', '交易对方', '商品说明', '备注', 'description', 'merchant'];
function findColumn(headers: string[], aliases: string[]) {
  for (const alias of aliases) {
    const index = headers.indexOf(alias);
    if (index >= 0) return index;
  }
  return -1;
}

function platformHeader(row: Row) {
  const headers = row.map(headerName);
  const date = findColumn(headers, DATE_HEADERS);
  const amount = findColumn(headers, AMOUNT_HEADERS);
  const direction = findColumn(headers, DIRECTION_HEADERS);
  const status = findColumn(headers, ['当前状态', '交易状态']);
  const merchant = findColumn(headers, ['交易对方', '交易对手']);
  const wechat = headers.includes('交易类型') && (headers.includes('交易单号') || headers.includes('当前状态'));
  const alipay = headers.includes('交易分类') && (headers.includes('交易订单号') || headers.includes('收/付款方式'));
  if (Math.min(date, amount, direction, status, merchant) < 0 || (!wechat && !alipay)) return null;

  const source: 'wechat' | 'alipay' = wechat ? 'wechat' : 'alipay';
  return {
    source, date, amount, direction, status, merchant,
    category: findColumn(headers, ['交易类型', '交易分类']),
    description: findColumn(headers, ['商品', '商品说明', '商品名称']),
    note: findColumn(headers, ['备注']),
    id: findColumn(headers, ['交易单号', '交易订单号', '交易号']),
    merchantId: findColumn(headers, ['商户单号', '商家订单号', '商户订单号']),
    originalId: findColumn(headers, ['原交易单号', '原交易订单号', '原订单号']),
  };
}

const refund = /退款|退货|退回款项|交易冲正/;
const fullRefund = /已全额退款|全额退款成功|退款完成\(全额\)/;
const unsuccessful = /待支付|待付款|等待支付|等待付款|未支付|未付款|支付失败|付款失败|交易失败|交易关闭|订单关闭|交易取消|已取消|已过期|已退还/;
const incompleteRefund = /退款中|退款申请|待退款|退款失败|退款关闭|退款取消/;
const balanceMovement = /^(?:零钱(?:提现|充值|通转入|通转出)|余额宝(?:转入|转出)|余额(?:充值|提现)|余利宝(?:转入|转出)|账户(?:充值|提现)|提现|充值提现|信用卡还款|花呗还款|银行卡还款|信用卡自动还款)/;
const transfer = /转账|红包|转入|转出/;
const friendPay = /亲友代付/;

function directionOf(value?: Cell): 'income' | 'expense' | 'neither' | undefined {
  const direction = headerName(value);
  if (/^(?:支出|借|借方|付款|消费|取款|扣款|转出|出|expense|debit|dr)$/.test(direction)) return 'expense';
  if (/^(?:收入|贷|贷方|收款|存款|转入|入|income|credit|cr)$/.test(direction)) return 'income';
  if (/^(?:不计收支|不计入收支|不计支出|其他|\/|-)$/.test(direction)) return 'neither';
}

function isDataRow(row: Row) {
  const filled = row.map(field).filter(Boolean);
  return filled.length > 0 && !/^(?:本页)?(?:合计|总计|小计|交易合计)(?:$|[:：\s])|^[-—=]{4,}|^共\s*\d+\s*笔/.test(filled[0]);
}

function createBill(source: BillSource, fileName: string, total: number): ParsedBill {
  return { source, fileName, total, dateRange: null, drafts: [], excluded: { income: 0, nonExpense: 0, invalid: 0 } };
}

function includeDate(bill: ParsedBill, date: string) {
  if (!bill.dateRange) bill.dateRange = [date, date];
  else {
    if (date < bill.dateRange[0]) bill.dateRange[0] = date;
    if (date > bill.dateRange[1]) bill.dateRange[1] = date;
  }
}

function platformBill(fileName: string, rows: Row[], indexes: NonNullable<ReturnType<typeof platformHeader>>): ParsedBill {
  const records = rows.filter(isDataRow).filter(row => !platformHeader(row));
  const bill = createBill(indexes.source, fileName, records.length);
  const occurrences = new Map<string, number>();
  const linkedRefunds = new Map<Row, number>();
  const refundsLinkedToOriginal = new Set<Row>();
  const originalsById = new Map<string, Row | null>();
  const linkedRefundIds = new Set<string>();

  for (const row of records) {
    if (directionOf(row[indexes.direction]) !== 'expense' || friendPay.test(field(row[indexes.category]))
      || refund.test(field(row[indexes.category])) || !parseTimestamp(row[indexes.date])) continue;
    for (const key of orderKeys(row)) originalsById.set(key, originalsById.has(key) && originalsById.get(key) !== row ? null : row);
  }
  for (const row of records) {
    const status = field(row[indexes.status]);
    if (!refund.test(field(row[indexes.category])) || unsuccessful.test(status) || incompleteRefund.test(status)) continue;
    const exactMatches = new Set(orderKeys(row).map(order => originalsById.get(order)).filter(Boolean));
    const cents = amountInCents(row[indexes.amount]);
    if (exactMatches.size !== 1 || cents == null || cents === 0) continue;
    const [original] = exactMatches;
    const refundId = displayText(row[indexes.id]);
    if (refundId && linkedRefundIds.has(refundId)) {
      refundsLinkedToOriginal.add(row);
      continue;
    }
    const alreadyRefunded = linkedRefunds.get(original) ?? 0;
    const originalAmount = amountInCents(original[indexes.amount]);
    if (originalAmount == null || alreadyRefunded + Math.abs(cents) > Math.abs(originalAmount)) continue;
    if (refundId) linkedRefundIds.add(refundId);
    linkedRefunds.set(original, alreadyRefunded + Math.abs(cents));
    refundsLinkedToOriginal.add(row);
  }

  for (const row of records) {
    const timestamp = parseTimestamp(row[indexes.date]);
    const cents = amountInCents(row[indexes.amount]);
    if (timestamp) includeDate(bill, timestamp.date);
    const category = displayText(row[indexes.category]);
    if (friendPay.test(category)) {
      bill.excluded.friendPay = (bill.excluded.friendPay ?? 0) + 1;
      continue;
    }
    if (!timestamp || cents == null) {
      bill.excluded.invalid++;
      continue;
    }

    const status = field(row[indexes.status]);
    const direction = directionOf(row[indexes.direction]);
    const merchant = displayText(row[indexes.merchant]);
    const description = [...new Set([displayText(row[indexes.description]), displayText(row[indexes.note])].filter(Boolean))].join(' · ');
    const isRefund = refund.test(category) || (direction === 'income' && refund.test(status));

    if (cents === 0 || unsuccessful.test(status) || (isRefund && incompleteRefund.test(status)) || balanceMovement.test(category) || refundsLinkedToOriginal.has(row) || (!isRefund && fullRefund.test(status))) {
      bill.excluded.nonExpense++;
      continue;
    }
    if (!isRefund && direction !== 'expense' && direction !== 'income') {
      bill.excluded[direction === 'neither' ? 'nonExpense' : 'invalid']++;
      continue;
    }

    const amountCents = Math.abs(cents);
    const explicitRefund = status.match(/(?:已退款|部分退款)[(（\s]*((?:¥|￥)?\s*\d[\d,.]*)/);
    const reportedRefund = explicitRefund ? amountInCents(explicitRefund[1]) : null;
    const linkedAmount = linkedRefunds.get(row) ?? 0;
    const refundedCents = Math.max(reportedRefund ?? 0, linkedAmount);
    if (!isRefund && refundedCents === amountCents) {
      bill.excluded.nonExpense++;
      continue;
    }

    const draft: BillDraft = {
      ...timestamp,
      id: draftId(indexes.source, row[indexes.id], [timestamp.date, timestamp.time, cents, merchant, description, category], occurrences),
      source: indexes.source,
      type: isRefund ? 'income' : direction === 'income' ? 'income' : 'expense',
      amountCents,
      merchant,
      description,
      providerCategory: category,
    };
    if (isRefund) {
      draft.reviewOnly = true;
      draft.reviewReason = '这笔退款未匹配原消费，请在原账目中核对。';
    } else if (refundedCents > 0 && refundedCents < amountCents) {
      draft.amountCents = amountCents - refundedCents;
      draft.reviewReason = `原金额 ¥${(amountCents / 100).toFixed(2)}，已退款 ¥${(refundedCents / 100).toFixed(2)}，请核对净支出。`;
    } else if (refund.test(status)) {
      draft.reviewOnly = true;
      draft.reviewReason = '退款金额待核对，请核对原账目后再记录净支出。';
    } else if (transfer.test(category)) {
      draft.reviewReason = '这是转账或红包，请确认是否计入账本。';
    }
    bill.drafts.push(draft);
  }
  return bill;

  function orderKeys(row: Row) {
    const trade = displayText(row[indexes.id]);
    const original = displayText(row[indexes.originalId]);
    const merchantOrder = displayText(row[indexes.merchantId]);
    return [trade && `trade:${trade}`, original && `trade:${original}`, merchantOrder && `merchant:${merchantOrder}`].filter(Boolean);
  }
}

function draftId(source: BillSource, value: Cell, fallback: (string | number)[], occurrences: Map<string, number>, scope = '') {
  // A numeric spreadsheet cell may already have lost precision in a long order number.
  const id = typeof value !== 'number' || Number.isSafeInteger(value) && Math.abs(value) < 1e15 ? displayText(value) : '';
  if (id) return stableId(source, scope, id);
  const key = JSON.stringify(fallback);
  const occurrence = (occurrences.get(key) ?? 0) + 1;
  occurrences.set(key, occurrence);
  return stableId(source, scope, key, occurrence);
}

function bankTable(fileName: string, sheets: Row[][]): BankBillTable {
  let candidate: { rows: Row[]; headerIndex: number; score: number } | undefined;
  for (const rows of sheets) {
    rows.slice(0, HEADER_SEARCH_ROWS).forEach((row, headerIndex) => {
      const headers = row.map(headerName);
      if (headers.filter(Boolean).length < 2 || parseTimestamp(row[0])) return;
      const score = [DATE_HEADERS, AMOUNT_HEADERS, DIRECTION_HEADERS, DESCRIPTION_HEADERS]
        .filter(aliases => findColumn(headers, aliases) >= 0).length;
      if (!candidate || score > candidate.score) candidate = { rows, headerIndex, score };
    });
  }
  if (!candidate) throw new Error('找不到账单表头。请选择包含交易明细的 XLSX 或 CSV 文件。');
  const headers = candidate.rows[candidate.headerIndex].map(field);
  return {
    fileName,
    headers,
    rows: candidate.rows.slice(candidate.headerIndex + 1).filter(isDataRow),
    headerKey: stableId('bank', ...headers.map(headerName)),
  };
}

export function parseBankBill(table: BankBillTable, mapping: BankBillMapping): ParsedBill {
  const required = [mapping.date, mapping.amount, mapping.description];
  const columns = [...required, mapping.direction, mapping.transactionId].filter(column => column !== undefined);
  if (required.some(column => !Number.isInteger(column)) || columns.some(column => column < 0 || column >= table.headers.length) || new Set(columns).size !== columns.length) {
    throw new Error('请选择不同的日期、金额和摘要列，并检查所选列是否存在。');
  }

  const bill = createBill('bank', table.fileName, table.rows.length);
  const occurrences = new Map<string, number>();
  const headers = table.headers.map(headerName);
  const accountColumn = findColumn(headers, ['账号', '卡号', '交易账号', '账户号', '银行卡号']);
  const currencyColumn = findColumn(headers, ['币种', '交易币种', '账户币种', 'currency']);
  const isExpense = mapping.amountMode === 'positive-expense' ? (cents: number) => cents > 0 : (cents: number) => cents < 0;

  for (const row of table.rows) {
    const timestamp = parseTimestamp(row[mapping.date]);
    const cents = amountInCents(row[mapping.amount]);
    const currency = headerName(row[currencyColumn]);
    if (timestamp) includeDate(bill, timestamp.date);
    if (!timestamp || cents == null || (currency && !/^(?:人民币|人民币元|元|cny|rmb|156|cnh|\/-?|-)$/i.test(currency))) {
      bill.excluded.invalid++;
      continue;
    }
    const description = displayText(row[mapping.description]);
    const direction = mapping.direction === undefined ? (isExpense(cents) ? 'expense' : 'income') : directionOf(row[mapping.direction]);
    const isRefund = /退款|退货(?:退款|入账|冲正|$)|冲正/.test(description);
    if (cents === 0 || balanceMovement.test(description) || direction === 'neither') {
      bill.excluded.nonExpense++;
      continue;
    }
    if (!isRefund && direction !== 'expense' && direction !== 'income') {
      bill.excluded.invalid++;
      continue;
    }

    const id = mapping.transactionId === undefined ? null : row[mapping.transactionId];
    const scope = `${table.headerKey}:${displayText(row[accountColumn])}:${id ? timestamp.date : ''}`;
    const providerCategory = isRefund ? '退款' : '';
    const draft: BillDraft = {
      ...timestamp,
      id: draftId('bank', id, [timestamp.date, timestamp.time, cents, description], occurrences, scope),
      source: 'bank',
      type: isRefund ? 'income' : direction === 'income' ? 'income' : 'expense',
      amountCents: Math.abs(cents),
      merchant: description,
      description,
      providerCategory,
    };
    if (isRefund) {
      draft.reviewOnly = true;
      draft.reviewReason = '这笔退款未匹配原消费，请在原账目中核对。';
    } else if (transfer.test(description)) {
      draft.reviewReason = '这是银行转账，请确认是否计入账本。';
    }
    bill.drafts.push(draft);
  }
  return bill;
}

async function readArchive(file: File, password?: string): Promise<Uint8Array | { kind: 'password'; incorrect: boolean }> {
  const zip = await import('@zip.js/zip.js');
  const reader = new zip.ZipReader(new zip.BlobReader(file), { useWebWorkers: false });
  try {
    const entries = await reader.getEntries();
    const csvFiles = entries.filter(entry => !entry.directory && /\.csv$/i.test(entry.filename) && !/(?:^|\/)__MACOSX\//.test(entry.filename));
    if (csvFiles.length !== 1) throw new Error('请选择只含一份 CSV 账单的 ZIP，或解压后选择 CSV 文件。');
    const entry = csvFiles[0];
    if (entry.directory !== false || entry.uncompressedSize > MAX_FILE_BYTES) throw new Error('解压后的账单太大，请按月份拆分后再试。');
    if (entry.encrypted && !password) return { kind: 'password', incorrect: false };
    try {
      return await entry.getData(new zip.Uint8ArrayWriter(), { password, checkCrc32: true });
    } catch (error) {
      if (entry.encrypted && error instanceof Error && [zip.ERR_INVALID_PASSWORD, zip.ERR_INVALID_CRC32, zip.ERR_INVALID_AUTHENTICATION_CODE].includes(error.message)) {
        return { kind: 'password', incorrect: true };
      }
      throw error;
    }
  } finally {
    await reader.close();
  }
}

async function validateWorkbook(file: File) {
  const zip = await import('@zip.js/zip.js');
  const reader = new zip.ZipReader(new zip.BlobReader(file));
  try {
    const entries = await reader.getEntries();
    if (entries.length > 1024 || entries.reduce((size, entry) => size + entry.uncompressedSize, 0) > MAX_WORKBOOK_BYTES) {
      throw new Error('解压后的表格太大，请按月份拆分后再试。');
    }
  } finally {
    await reader.close();
  }
}

export async function readBillFile(file: File, password?: string): Promise<BillReadResult> {
  if (!file.size) throw new Error('文件是空的，请选择有交易明细的账单。');
  if (file.size > MAX_FILE_BYTES) throw new Error('账单超过 16 MB，请按月份拆分后再试。');
  const extension = file.name.toLowerCase().split('.').at(-1);
  let content: ArrayBuffer | string;
  if (extension === 'zip') {
    const csv = await readArchive(file, password);
    if (!(csv instanceof Uint8Array)) return csv;
    content = decodeCsv(csv);
  } else if (extension === 'csv') {
    content = decodeCsv(await file.arrayBuffer());
  } else if (extension === 'xlsx') {
    await validateWorkbook(file);
    content = await file.arrayBuffer();
  } else {
    throw new Error('请选择 XLSX、CSV 或支付宝账单 ZIP 文件。');
  }

  const sheets = readWorkbook(content);
  for (const rows of sheets) {
    for (let index = 0; index < Math.min(rows.length, HEADER_SEARCH_ROWS); index++) {
      const header = platformHeader(rows[index]);
      if (header) return { kind: 'parsed', bill: platformBill(file.name, rows.slice(index + 1), header) };
    }
  }
  return { kind: 'bank', table: bankTable(file.name, sheets) };
}
