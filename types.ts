export type TransactionType = 'income' | 'expense';
export type Role = 'admin' | 'editor';

export interface Member {
  id: string;
  name: string;
  role: Role;
  avatar?: string; // Color code or initial
}

export interface CategoryItem {
  id: string;
  name: string;
  type: TransactionType;
  isDefault?: boolean;
  subTags?: string[];
}

export interface Transaction {
  id: string;
  date: string;
  amount: number;
  type: TransactionType;
  category: string;
  description: string;
  bill_source_ids?: string[];
  tags: string[]; // New: Custom tags
  userId: string; // Changed from user string to userId for relation
  userName: string; // Snapshot of name for display
}

export interface Budget {
  category: string;
  limit: number;
  description?: string; // Budget execution explanation
}

export interface ExpenseSummary {
  category: string;
  spent: number;
  limit: number;
  remaining: number;
}
