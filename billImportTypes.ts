import type { TransactionType } from './types';

export type BillSource = 'wechat' | 'alipay' | 'bank';

export interface BillDraft {
  id: string;
  source: BillSource;
  date: string;
  time: string;
  amountCents: number;
  type: TransactionType;
  merchant: string;
  description: string;
  providerCategory: string;
  reviewReason?: string;
  reviewOnly?: boolean;
}

export interface BillExclusions {
  income: number;
  nonExpense: number;
  invalid: number;
  friendPay?: number;
}

export interface ParsedBill {
  source: BillSource;
  fileName: string;
  total: number;
  dateRange: [string, string] | null;
  drafts: BillDraft[];
  excluded: BillExclusions;
}

export interface BankBillMapping {
  date: number;
  amount: number;
  description: number;
  direction?: number;
  transactionId?: number;
  amountMode?: 'negative-expense' | 'positive-expense';
}

export interface BankBillTable {
  fileName: string;
  headers: string[];
  rows: (string | number | Date | null)[][];
  headerKey: string;
}

export type BillReadResult =
  | { kind: 'parsed'; bill: ParsedBill }
  | { kind: 'bank'; table: BankBillTable }
  | { kind: 'password'; incorrect: boolean };

export interface BillReviewItem extends BillDraft {
  category: string;
  tags: string[];
  decision: 'pending' | 'saved' | 'skipped' | 'duplicate';
  possibleDuplicate?: boolean;
  reviewIndividually?: boolean;
  classificationOrigin?: 'suggested' | 'manual';
  classificationConflict?: boolean;
  mergedItems?: BillReviewItem[];
}

export interface BillSession {
  id: string;
  revision?: number;
  fileName: string;
  source: BillSource;
  total: number;
  dateRange: ParsedBill['dateRange'];
  excluded: BillExclusions;
  items: BillReviewItem[];
  repeated: number;
  lastAction?: { id: string; decision: 'saved' | 'skipped' };
}
