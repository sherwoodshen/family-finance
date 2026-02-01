import { STORAGE_KEYS, INITIAL_CATEGORIES } from '../constants';
import { Transaction, Budget, Member, CategoryItem } from '../types';
import { v4 as uuidv4 } from 'uuid';

// --- Transactions ---
export const getStoredTransactions = (): Transaction[] => {
  const data = localStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
  return data ? JSON.parse(data) : [];
};

export const saveStoredTransactions = (transactions: Transaction[]) => {
  localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(transactions));
};

// --- Budgets ---
export const getStoredBudgets = (): Budget[] => {
  const data = localStorage.getItem(STORAGE_KEYS.BUDGETS);
  return data ? JSON.parse(data) : null;
};

export const saveStoredBudgets = (budgets: Budget[]) => {
  localStorage.setItem(STORAGE_KEYS.BUDGETS, JSON.stringify(budgets));
};

// --- Members ---
export const getStoredMembers = (): Member[] => {
  const data = localStorage.getItem(STORAGE_KEYS.MEMBERS);
  if (data) return JSON.parse(data);
  
  // Initialize with no members, App will handle first admin creation
  return [];
};

export const saveStoredMembers = (members: Member[]) => {
  localStorage.setItem(STORAGE_KEYS.MEMBERS, JSON.stringify(members));
};

// --- Categories ---
export const getStoredCategories = (): CategoryItem[] => {
  const data = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
  if (data) return JSON.parse(data);
  return INITIAL_CATEGORIES;
};

export const saveStoredCategories = (categories: CategoryItem[]) => {
  localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(categories));
};

// --- Session ---
export const getLastUserId = (): string | null => {
  return localStorage.getItem(STORAGE_KEYS.LAST_USER_ID);
};

export const saveLastUserId = (id: string | null) => {
  if (id) localStorage.setItem(STORAGE_KEYS.LAST_USER_ID, id);
  else localStorage.removeItem(STORAGE_KEYS.LAST_USER_ID);
};
