import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CreditCard, FileUp, Pencil, RotateCcw, X } from 'lucide-react';
import type { BankBillMapping, BankBillTable, BillReviewItem, BillSession, BillSource, ParsedBill } from '../billImportTypes';
import type { Budget, CategoryItem, Transaction, TransactionType } from '../types';
import { readBillFile, parseBankBill } from '../services/billParsing';
import { omitPendingFriendPay, recordedBillIds, createBillSession, findPossibleBillDuplicate, suggestBillClassification, reorganizePendingBills } from '../services/billImportReview';
import { readBillSessions, writeBillSession } from '../services/billImportSession';
import { applyCloudReview, billCloud, BillSyncConflict, checkCloudBill, readCloudBills, saveCloudBill } from '../services/billCloudSession';
import '../bill-import.css';

const SOURCE_LABELS: Record<BillSource, string> = { wechat: '微信支付', alipay: '支付宝', bank: '银行卡' };
const YUAN = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const progressError = '暂时无法保存本机导入进度，请重试。';

interface BillImportProps {
  memberId: string;
  categories: CategoryItem[];
  budgets: Budget[];
  transactions: Transaction[];
  onSave: (item: BillReviewItem) => Promise<{ transaction: Transaction; inserted: boolean }>;
  onUndoSave: (item: BillReviewItem) => Promise<boolean>;
  onCloudTransactions: (added: Transaction[], removed: string[]) => void;
  onAddTag: (categoryId: string, tag: string) => Promise<void>;
  onClose: () => void;
  onPendingChange?: () => void;
  initialMode?: 'pending' | 'upload';
}

type Screen = 'picker' | 'mapping' | 'summary' | 'review' | 'finish' | 'reorganize';
type Operation = 'read' | 'save' | 'progress';

function draftCount(session: BillSession) {
  const counts = { pending: 0, saved: 0, skipped: 0, duplicate: session.repeated ?? 0, review: 0 };
  for (const item of session.items) {
    counts[item.decision]++;
    if (item.decision === 'pending' && (item.reviewReason || item.possibleDuplicate || item.classificationConflict || !item.category)) counts.review++;
  }
  return counts;
}

function updateDecision(session: BillSession, item: BillReviewItem, decision: BillReviewItem['decision']): BillSession {
  return {
    ...session,
    items: session.items.map(row => row.id === item.id ? { ...item, decision } : row),
    lastAction: decision === 'saved' || decision === 'skipped' ? { id: item.id, decision } : session.lastAction,
  };
}

function getPendingBatches(batches: BillSession[], categories: CategoryItem[], transactions: Transaction[]) {
  const recorded = recordedBillIds(transactions);
  return batches.map(batch => batch.revision !== undefined ? batch : ({ ...batch, items: batch.items.map(item => {
    // Older sessions tracked expenses only and did not store a direction.
    const migrated = item.type ? item : { ...item, type: 'expense' as const };
    if (migrated.decision !== 'pending') return migrated;
    if (recorded.has(migrated.id)) return { ...migrated, decision: 'duplicate' as const };
    return migrated.category || migrated.reviewOnly ? migrated : {
      ...migrated, ...(migrated.classificationOrigin === 'manual' ? {} : {
        ...suggestBillClassification(migrated, categories, transactions), classificationOrigin: 'suggested' as const,
      }),
    };
  }) })).filter(batch => batch.items.some(item => item.decision === 'pending'));
}

export function BillImport({ memberId, categories, budgets, transactions, onSave, onUndoSave, onCloudTransactions, onAddTag, onClose, onPendingChange, initialMode }: BillImportProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;

  const [screen, setScreen] = useState<Screen>('picker');
  const [pickerMode, setPickerMode] = useState<'all' | 'pending' | 'upload'>(initialMode ?? 'all');
  const [session, setSession] = useState<BillSession | null>(null);
  const [pendingBatches, setPendingBatches] = useState<BillSession[]>([]);
  const [cloudBatches, setCloudBatches] = useState<BillSession[]>([]);
  const [cloudMember, setCloudMember] = useState<string | null>(null);
  const [cloudLogin, setCloudLogin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [error, setError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [bankTable, setBankTable] = useState<BankBillTable | null>(null);
  const [editing, setEditing] = useState<BillReviewItem | null>(null);
  const [recovery, setRecovery] = useState<{ session: BillSession; screen?: Screen } | null>(null);
  const cloudReady = cloudMember === memberId;
  const visibleBatches = [
    ...(cloudReady ? cloudBatches : []),
    ...pendingBatches.filter(local => !cloudReady || !cloudBatches.some(remote => remote.id === local.id)),
  ];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  useEffect(() => {
    if (!billCloud) return;
    let active = true;
    const update = (member: unknown) => { if (active) setCloudMember(typeof member === 'string' ? member : null); };
    void billCloud.auth.getSession().then(({ data }) => update(data.session?.user.app_metadata.bill_member_id));
    const { data: { subscription } } = billCloud.auth.onAuthStateChange((_event, next) => {
      update(next?.user.app_metadata.bill_member_id);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  async function refreshCloud() {
    const batches = await readCloudBills(memberId);
    setCloudBatches(getPendingBatches(batches, categoriesRef.current, transactionsRef.current));
  }

  useEffect(() => {
    if (screen !== 'picker' || !cloudReady) return;
    void run('read', refreshCloud, '无法读取云端待审核账单，请重试。');
  }, [screen, cloudReady, memberId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void readBillSessions(memberId).then(previous => {
      if (!active) return;
      setPendingBatches(getPendingBatches(previous, categoriesRef.current, transactionsRef.current));
    }).catch(() => {
      if (active) setError('无法读取本机导入进度。请检查浏览器存储后重试。');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [memberId]);

  const counts = useMemo(() => session && draftCount(session), [session]);
  const reorganized = useMemo(() => screen === 'reorganize' && session
    ? reorganizePendingBills(session, categories, transactions) : null, [screen, session, categories, transactions]);
  const current = useMemo(() => session?.items.find(item => item.decision === 'pending'), [session]);
  const actualScreen = screen === 'review' && !current ? 'finish' : screen;
  const possibleDuplicate = useMemo(() => !!current && (transactions.some(row => row.id === current.id)
    || findPossibleBillDuplicate(current, transactions)), [current, transactions]);

  async function run(kind: Operation, action: () => Promise<void>, fallback: string) {
    if (working.current) return;
    working.current = true;
    setOperation(kind);
    setError('');
    try { await action(); }
    catch (err) {
      if (err instanceof BillSyncConflict) {
        setRecovery(null);
        resetPicker();
        try { await refreshCloud(); } catch { setCloudBatches([]); }
      }
      setError(kind === 'save' && typeof err === 'object' && err !== null && 'code' in err && err.code === 'PT422'
        ? '有原始流水已入账。请刷新账本后核对；小票可拆开逐笔审核。'
        : (kind === 'read' || err instanceof BillSyncConflict) && err instanceof Error ? err.message : fallback);
    }
    finally { working.current = false; setOperation(null); }
  }

  async function persist(next: BillSession, target?: Screen, createInCloud = false): Promise<BillSession | null> {
    try {
      if (next.revision !== undefined || createInCloud) {
        if (!cloudReady) throw new Error('请重新登录云同步账号。');
        next = await saveCloudBill(memberId, next);
        setCloudBatches(previous => getPendingBatches([next, ...previous.filter(batch => batch.id !== next.id)],
          categoriesRef.current, transactionsRef.current));
      } else {
        const batches = await writeBillSession(memberId, next);
        setPendingBatches(getPendingBatches(batches, categoriesRef.current, transactionsRef.current));
      }
    }
    catch (err) {
      if (err instanceof BillSyncConflict) throw err;
      setError(next.revision !== undefined || createInCloud ? '云端进度保存失败，请检查连接后重试。' : progressError);
      return null;
    }
    setSession(next);
    onPendingChange?.();
    setRecovery(null);
    if (target) setScreen(target);
    return next;
  }

  async function acceptBill(bill: ParsedBill): Promise<boolean> {
    const next = createBillSession(bill, categoriesRef.current, transactionsRef.current);
    if (!await persist(next, 'summary', cloudReady)) return false;
    setBankTable(null);
    setFile(null);
    return true;
  }

  async function commitCloudReview(batch: BillSession, ids: string[], action: 'save' | 'skip' | 'undo') {
    if (!cloudReady) throw new Error('请重新登录云同步账号。');
    const result = await applyCloudReview(batch, ids, action);
    onCloudTransactions(result.transactions, result.removed);
    setSession(result.session);
    setCloudBatches(previous => [result.session, ...previous.filter(item => item.id !== batch.id)]
      .filter(item => item.items.some(row => row.decision === 'pending')));
    onPendingChange?.();
  }

  function splitCurrentReceipt() {
    if (!session || !current?.mergedItems || recovery) return;
    const recorded = recordedBillIds(transactionsRef.current);
    const items = session.items.flatMap(item => item.id !== current.id ? [item] :
      item.mergedItems!.map(row => ({
        ...row,
        ...(item.classificationOrigin === 'manual' ? { category: item.category, tags: item.tags, classificationOrigin: 'manual' as const } : {}),
        reviewIndividually: true, decision: recorded.has(row.id) ? 'duplicate' as const : row.decision,
      })));
    void run('progress', async () => { await persist({ ...session, items }); }, progressError);
  }

  function openFile(selected: File, pass?: string) {
    setFile(selected);
    return run('read', async () => {
      const result = await readBillFile(selected, pass);
      if (result.kind === 'password') {
        setNeedsPassword(true);
        setPassword('');
        if (result.incorrect) setError('密码有误，请核对账单的解压密码。');
        return;
      }
      setNeedsPassword(false);
      setPassword('');
      if (result.kind === 'bank') {
        setBankTable(result.table);
        setScreen('mapping');
        return;
      }
      await acceptBill(result.bill);
    }, '无法读取账单，请重新选择文件。');
  }

  function resetPicker(nextMode?: 'all' | 'pending' | 'upload') {
    setSession(null);
    setFile(null);
    setBankTable(null);
    setPassword('');
    setNeedsPassword(false);
    setError('');
    if (nextMode) setPickerMode(nextMode);
    setScreen('picker');
  }

  function close() {
    if (working.current) return;
    if (editing) {
      setEditing(null);
      setError('');
    } else if (screen !== 'picker') resetPicker();
    else onClose();
  }

  function pauseReview() {
    if (!session || recovery) return;
    if (session.revision !== undefined) { resetPicker('pending'); return; }
    void run('progress', async () => {
      if (await persist(session)) resetPicker('pending');
    }, progressError);
  }

  async function addClassificationTag(categoryId: string, tag: string) {
    if (!session || !current || current.reviewOnly || recovery) return false;
    let saved = false;
    await run('progress', async () => {
      await onAddTag(categoryId, tag);
      saved = true;
      const next = { ...session, items: session.items.map(item => item.id === current.id
        ? { ...item, tags: [...new Set([...item.tags, tag])], classificationOrigin: 'manual' as const, classificationConflict: false } : item) };
      if (!await persist(next)) setRecovery({ session: next });
    }, '新标签保存失败，请重试。');
    return saved;
  }

  function decide(decision: 'saved' | 'skipped') {
    if (!session || !current || working.current || recovery) return;
    const recorded = recordedBillIds(transactionsRef.current);
    if (session.revision === undefined && recorded.has(current.id)) {
      void run('progress', async () => { await persist(updateDecision(session, current, 'duplicate')); }, progressError);
      return;
    }
    if (decision === 'saved') {
      if (current.mergedItems?.some(item => recorded.has(item.id))) {
        setError('小票中有流水已经入账，请拆开小票后核对剩余流水。');
        return;
      }
      if (current.reviewOnly) {
        setError(current.reviewReason || '这条退款流水请在原消费中核对。');
        return;
      }
      if (!categories.some(category => category.type === current.type && category.name === current.category)) {
        setError('请选择分类后再入账。');
        return;
      }
    }
    void run(decision === 'saved' ? 'save' : 'progress', async () => {
      if (session.revision !== undefined) {
        await commitCloudReview(session, [current.id], decision === 'saved' ? 'save' : 'skip');
        return;
      }
      const result = decision === 'saved' ? await onSave(current) : null;
      const next = updateDecision(session, current, result?.inserted === false ? 'duplicate' : decision);
      if (!await persist(next) && result) setRecovery({ session: next });
    }, decision === 'saved' ? '入账失败，账单还在当前卡片。请重试。' : progressError);
  }

  function changeClassification(changes: Partial<Pick<BillReviewItem, 'type' | 'category' | 'tags'>>) {
    if (!session || !current || current.reviewOnly || recovery) return;
    void run('progress', async () => {
      await checkCloudBill(memberId, session);
      const updated: BillReviewItem = { ...current, ...changes, classificationOrigin: 'manual', classificationConflict: false };
      updated.possibleDuplicate = findPossibleBillDuplicate(updated, transactionsRef.current);
      await persist({ ...session, items: session.items.map(item => item.id === updated.id ? updated : item) });
    }, progressError);
  }

  function undo() {
    if (!session?.lastAction || working.current || recovery) return;
    const action = session.lastAction;
    const row = session.items.find(item => item.id === action.id && item.decision === action.decision);
    if (!row) return;
    void run('progress', async () => {
      if (session.revision !== undefined) {
        await commitCloudReview(session, [row.id], 'undo');
        setScreen('review');
        return;
      }
      if (action.decision === 'saved' && !await onUndoSave(row)) {
        if (await persist({ ...session, lastAction: undefined })) setError('这笔账已在账本中变更，请从账本核对。');
        return;
      }
      const next = { ...updateDecision(session, row, 'pending'), lastAction: undefined };
      if (!await persist(next, 'review') && action.decision === 'saved') {
        setRecovery({ session: next, screen: 'review' });
      }
    }, '撤销失败，请重试。');
  }

  const title = actualScreen === 'review' ? '审核账单'
    : actualScreen === 'picker' && pickerMode === 'pending' ? '待审账单'
    : actualScreen === 'picker' && pickerMode === 'upload' ? '导入新账单'
    : '导入账单';
  const busy = operation !== null;
  const excluded = session ? session.excluded.income + session.excluded.nonExpense + session.excluded.invalid + (session.excluded.friendPay ?? 0) : 0;
  const showPendingSection = pickerMode === 'all' || pickerMode === 'pending';
  const showUploadSection = pickerMode === 'all' || pickerMode === 'upload';

  return (
    <dialog ref={dialogRef} className="bill-import" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}>
      <div className="bill-layout" inert={!!editing}>
        <header className="bill-header">
          <div className="bill-width">
            <button type="button" className="bill-icon-action" aria-label={screen === 'picker' ? '返回账本' : '返回导入账单'} disabled={busy || !!recovery} onClick={close}><ArrowLeft size={21} /></button>
            <h1 id={titleId}>{title}</h1>
            {(actualScreen === 'review' || actualScreen === 'summary' || actualScreen === 'finish') && session?.lastAction && (
              <button type="button" className="bill-icon-action" disabled={busy || !!recovery} onClick={undo}><RotateCcw size={16} />撤销</button>
            )}
          </div>
        </header>
        <main className="bill-body" aria-busy={loading || busy}>
          {loading && <p className="bill-width bill-flow" role="status">正在读取导入进度…</p>}
          {!loading && actualScreen === 'picker' && (
            <div className="bill-width bill-flow">
              {showPendingSection && billCloud && <section className="bill-batches" aria-label="跨设备续审">
                <h2>跨设备续审</h2>
                {cloudReady ? <>
                  <p className="bill-help">云同步已登录。仅同步审核进度，原文件留在本机。</p>
                  <button type="button" disabled={busy} onClick={() => void run('read', refreshCloud, '刷新云端账单失败。')}>刷新云端账单</button>
                  {pendingBatches.length > 0 && <button type="button" disabled={busy} onClick={() => void run('progress', async () => {
                    for (const batch of pendingBatches) {
                      await saveCloudBill(memberId, batch);
                      const remaining = await writeBillSession(memberId, { ...batch, items: [] });
                      setPendingBatches(remaining);
                    }
                    await refreshCloud();
                  }, '同步未完成。未同步的批次仍保存在本机，请重试。')}>同步本机待审核账单</button>}
                  <button type="button" disabled={busy} onClick={() => void run('progress', async () => {
                    const result = await billCloud.auth.signOut({ scope: 'local' });
                    if (result.error) throw result.error;
                    setCloudMember(null); setCloudBatches([]);
                  }, '退出云同步失败。')}>退出云同步</button>
                </> : <button type="button" disabled={busy} onClick={() => setCloudLogin(!cloudLogin)}>
                  {cloudLogin ? '取消登录' : '登录云同步'}
                </button>}
                {!cloudReady && cloudLogin && <form className="bill-fields" onSubmit={event => {
                  event.preventDefault();
                  const values = new FormData(event.currentTarget);
                  void run('read', async () => {
                    const result = await billCloud.auth.signInWithPassword({
                      email: String(values.get('email')), password: String(values.get('password')),
                    });
                    if (result.error) throw new Error('登录失败，请检查邮箱和密码。');
                    if (result.data.user?.app_metadata.bill_member_id !== memberId) {
                      await billCloud.auth.signOut({ scope: 'local' });
                      throw new Error('该账号未绑定当前账本成员。');
                    }
                    setCloudLogin(false);
                    await refreshCloud();
                  }, '无法登录云同步。');
                }}>
                  <label className="bill-label">邮箱<input name="email" type="email" autoComplete="username" required disabled={busy} /></label>
                  <label className="bill-label">密码<input name="password" type="password" autoComplete="current-password" required disabled={busy} /></label>
                  <button type="submit" className="bill-action bill-primary" disabled={busy}>登录</button>
                </form>}
              </section>}
              {showPendingSection && visibleBatches.length > 0 && <section className="bill-batches" aria-label="待审核账单">
                <h2>待审核账单</h2>
                {visibleBatches.map(batch => <div className="bill-batch-entry" key={batch.id}>
                  <button type="button" disabled={busy} onClick={() => {
                    const filtered = omitPendingFriendPay(batch);
                    setError('');
                    if (filtered === batch) { setSession(batch); setScreen('review'); }
                    else void run('progress', async () => { await persist(filtered, 'review'); }, progressError);
                  }}>
                    <span><strong>{SOURCE_LABELS[batch.source]} · {batch.revision === undefined ? '本机' : '已同步'}</strong><span>{batch.fileName}</span></span>
                    <span>剩 {draftCount(batch).pending} 笔 <ArrowRight size={16} /></span>
                  </button>
                  <button type="button" className="bill-text-action" disabled={busy} onClick={() => {
                    setError(''); setSession(batch); setScreen('reorganize');
                  }}>按新规则重新整理</button>
                </div>)}
              </section>}
              {pickerMode === 'pending' && visibleBatches.length === 0 && (
                <section className="bill-batches" aria-label="暂无待审核账单">
                  <h2>暂无待审核账单</h2>
                  <p className="bill-help">目前没有需要继续核对的账单批次。你可以直接导入新的账单文件。</p>
                  <button type="button" className="bill-action bill-primary" disabled={busy} onClick={() => { setError(''); setPickerMode('upload'); }}>
                    <FileUp size={18} />去导入新账单
                  </button>
                </section>
              )}
              {showUploadSection && <>
                <h2>选择账单文件</h2>
                <p className="bill-help">微信 XLSX、支付宝 ZIP 或 CSV、银行卡 XLSX 或 CSV。</p>
                <input ref={fileInput} type="file" hidden accept=".xlsx,.csv,.zip" onChange={event => {
                  const selected = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (!selected || working.current) return;
                  setNeedsPassword(false);
                  setPassword('');
                  void openFile(selected);
                }} />
                <div className="bill-upload">
                  <button type="button" className="bill-action bill-primary" disabled={busy} onClick={() => fileInput.current?.click()}>
                    <FileUp size={19} />{operation === 'read' ? '正在读取账单…' : '从手机选择文件'}
                  </button>
                </div>
                {file && <p className="bill-name">{file.name}</p>}
                {needsPassword && file && (
                  <form className="bill-fields" onSubmit={event => { event.preventDefault(); void openFile(file, password); }}>
                    <label className="bill-label">ZIP 解压密码
                      <input type="password" autoComplete="off" required value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
                    </label>
                    <button className="bill-action" type="submit" disabled={busy || !password}>解压并识别</button>
                  </form>
                )}
                {error && <p className="bill-alert" role="alert">{error}</p>}
                {!needsPassword && file && error && <button type="button" className="bill-text-action" disabled={busy} onClick={() => void openFile(file)}>重新读取此文件</button>}
              </>}
              {pickerMode === 'upload' && (visibleBatches.length > 0 || billCloud) && (
                <div style={{ marginTop: 18 }}>
                  <button type="button" className="bill-text-action" disabled={busy} onClick={() => { setError(''); setPickerMode('pending'); }}>
                    {visibleBatches.length > 0 ? `查看待审核账单（${visibleBatches.length} 批）` : '跨设备续审 / 登录云同步'}
                  </button>
                </div>
              )}
              {pickerMode === 'pending' && visibleBatches.length > 0 && (
                <button type="button" className="bill-text-action" disabled={busy} onClick={() => { setError(''); setPickerMode('upload'); }}>
                  改为导入新账单文件
                </button>
              )}
            </div>
          )}
          {actualScreen === 'mapping' && bankTable && (
            <div className="bill-width bill-flow">
              <h2>匹配银行卡账单列</h2>
              <p className="bill-name">{bankTable.fileName}</p>
              <BankMappingForm table={bankTable} busy={busy} onSubmit={mapping => {
                void run('read', async () => {
                  if (!await acceptBill(parseBankBill(bankTable, mapping))) return;
                  try { localStorage.setItem(`bill-column-mapping:${bankTable.headerKey}`, JSON.stringify(mapping)); }
                  catch { /* This import is already stored and can continue. */ }
                }, '无法按所选列读取银行卡账单。');
              }} />
              {error && <p className="bill-alert" role="alert">{error}</p>}
              <button type="button" className="bill-text-action" disabled={busy} onClick={() => resetPicker('upload')}>选其他文件</button>
            </div>
          )}
          {session && counts && reorganized && (
            <div className="bill-width bill-flow">
              <h2>按新规则重新整理</h2>
              <p className="bill-name">{session.fileName}</p>
              <dl className="bill-counts">
                <div><dt>当前待审核</dt><dd>{counts.pending} 笔</dd></div>
                <div><dt>整理后待审核</dt><dd>{draftCount(reorganized).pending} 笔</dd></div>
                <div><dt>新排除的亲友代付</dt><dd>{(reorganized.excluded.friendPay ?? 0) - (session.excluded.friendPay ?? 0)} 笔</dd></div>
              </dl>
              <p className="bill-help">只重新整理待审核项，不会自动入账。手动分类、已入账和已跳过的记录保持原样。</p>
              <p className="bill-help">旧批次未标记分类来源时，已填写的分类和标签会保留，避免覆盖你的选择。</p>
              {error && <p className="bill-alert" role="alert">{error}</p>}
            </div>
          )}
          {session && counts && (actualScreen === 'summary' || actualScreen === 'finish') && (
            <div className="bill-width bill-flow">
              <h2>{actualScreen === 'finish' ? '导入结果' : `${SOURCE_LABELS[session.source]}账单`}</h2>
              <p className="bill-name">{session.fileName}</p>
              {session.dateRange && <p className="bill-help">{session.dateRange[0]} 至 {session.dateRange[1]}</p>}
              <dl className="bill-counts">
                <div><dt>识别到的流水</dt><dd>{session.total} 笔</dd></div>
                {actualScreen === 'summary' && <div><dt>待审核</dt><dd>{counts.pending} 笔</dd></div>}
                {actualScreen === 'summary' && counts.review > 0 && <div><dt>其中需核对</dt><dd>{counts.review} 笔</dd></div>}
                {(actualScreen === 'finish' || counts.saved > 0) && <div><dt>已入账</dt><dd>{counts.saved} 笔</dd></div>}
                {(actualScreen === 'finish' || counts.skipped > 0) && <div><dt>已手动跳过</dt><dd>{counts.skipped} 笔</dd></div>}
                <div><dt>重复流水</dt><dd>{counts.duplicate} 笔</dd></div>
                {excluded > 0 && <div><dt>自动排除</dt><dd>{excluded} 笔</dd></div>}
              </dl>
              {excluded > 0 && <details className="bill-excluded">
                <summary>查看排除原因</summary>
                <ul>
                  {session.excluded.income > 0 && <li>收入 {session.excluded.income} 笔</li>}
                  {session.excluded.nonExpense > 0 && <li>非消费或已全额退款 {session.excluded.nonExpense} 笔</li>}
                  {session.excluded.invalid > 0 && <li>日期、金额或收支方向无法读取 {session.excluded.invalid} 笔</li>}
                  {!!session.excluded.friendPay && <li>亲友代付 {session.excluded.friendPay} 笔（不计支出）</li>}
                </ul>
              </details>}
              {error && <p className="bill-alert" role="alert">{error}</p>}
              {actualScreen === 'summary' && counts.pending === 0 && <p className="bill-status">这份账单没有待审核的流水。</p>}
              {actualScreen === 'summary' && session.items.some(item => item.mergedItems) &&
                <p className="bill-help">同月同类消费已合并为待审核小票。每张小票入账后是一条流水，明细保留在备注。</p>}
            </div>
          )}
          {actualScreen === 'review' && current && session && counts && (
            <div className="bill-width bill-review-space">
              <div className="bill-progress">
                <span><strong>第 {session.items.length - counts.pending + 1} / {session.items.length} 笔</strong></span>
                <button type="button" className="bill-progress-link" disabled={busy || !!recovery} onClick={() => { setError(''); setScreen('summary'); }}>本次账单</button>
              </div>
              <progress value={session.items.length - counts.pending} max={session.items.length} aria-label="账单审核进度" />
              <div className="bill-stage" key={current.id}>
                <SwipeBillCard item={current} possibleDuplicate={possibleDuplicate} disabled={busy || !!recovery} onDecision={decide}
                  onEdit={() => { if (!current.reviewOnly && !current.mergedItems) { setError(''); setEditing(current); } }} />
                {current.mergedItems && <details className="bill-receipt">
                  <summary>查看原始明细（{current.mergedItems.length} 笔）</summary>
                  <div className="bill-receipt-body">
                    <ul className="bill-receipt-rows">{current.mergedItems.map(item => <li key={item.id}>
                      <span><strong>{item.merchant || item.description}</strong><small>{item.date} {item.time}</small></span>
                      <strong>¥{YUAN.format(item.amountCents / 100)}</strong>
                    </li>)}</ul>
                    <button type="button" className="bill-action" disabled={busy || !!recovery} onClick={splitCurrentReceipt}>拆开逐笔审核</button>
                  </div>
                </details>}
                {!current.reviewOnly && <div key={`${current.type}:${current.category}`}><BillClassification item={current} categories={categories} budgets={budgets}
                  disabled={busy || !!recovery} onType={type => {
                    if (type === current.type || current.mergedItems) return;
                    changeClassification({ type, ...suggestBillClassification({ ...current, type }, categories, transactions) });
                  }} onCategory={category => changeClassification({ category, tags: [] })}
                  onAddTag={addClassificationTag} onTag={tag => changeClassification({
                    tags: current.tags.includes(tag) ? current.tags.filter(value => value !== tag) : [...current.tags, tag],
                  })} /></div>}
                <p className="bill-card-hint">{current.mergedItems ? '小票将以合计金额入账，明细自动写入备注。' : current.reviewOnly ? '左滑跳过此流水' : '左滑跳过 · 右滑入账 · 点按卡片编辑其他字段'}</p>
                {error && !editing && <p className="bill-alert" role="alert">{error}</p>}
              </div>
            </div>
          )}
        </main>
        {recovery ? (
          <footer className="bill-footer"><div className="bill-width">
            <button type="button" className="bill-action bill-primary" disabled={busy} onClick={() => void run('progress', async () => {
              await persist(recovery.session, recovery.screen);
            }, progressError)}>重试保存进度</button>
          </div></footer>
        ) : reorganized ? (
          <footer className="bill-footer"><div className="bill-width">
            <button type="button" className="bill-action bill-primary" disabled={busy} onClick={() => void run('progress', async () => {
              await persist(reorganized, 'summary');
            }, progressError)}>确认重新整理</button>
            <button type="button" className="bill-text-action" disabled={busy} onClick={() => resetPicker('pending')}>取消</button>
          </div></footer>
        ) : actualScreen === 'review' && current ? (
          <footer className="bill-footer"><div className="bill-width bill-review-actions">
            <button type="button" className="bill-action" disabled={busy} onClick={() => decide('skipped')}><ArrowLeft size={19} />跳过</button>
            <button type="button" className="bill-action" disabled={busy} onClick={pauseReview}>缓一缓</button>
            <button type="button" className="bill-action bill-primary" disabled={busy || current.reviewOnly} onClick={() => decide('saved')}>
              {operation === 'save' ? '正在入账…' : <>入账<ArrowRight size={19} /></>}
            </button>
          </div></footer>
        ) : (actualScreen === 'summary' || actualScreen === 'finish') && counts && (
          <footer className="bill-footer"><div className="bill-width">
            {actualScreen === 'summary' && counts.pending > 0
              ? <button type="button" className="bill-action bill-primary" disabled={busy} onClick={() => { setError(''); setScreen('review'); }}>开始审核<ArrowRight size={19} /></button>
              : <button type="button" className="bill-action bill-primary" onClick={onClose}><Check size={19} />返回账本</button>}
            <button type="button" className="bill-text-action" onClick={() => resetPicker('upload')}>选其他文件</button>
          </div></footer>
        )}
      </div>
      {editing && session && (
        <DraftEditor item={editing} categories={categories} busy={busy} error={error} onClose={close} onSubmit={updated => {
          void run('progress', async () => {
            const next: BillSession = { ...session, items: session.items.map(item => item.id === updated.id
              ? { ...updated, classificationOrigin: 'manual', classificationConflict: false } : item) };
            if (await persist(next)) setEditing(null);
          }, progressError);
        }} />
      )}
    </dialog>
  );
}


function BillClassification({ item, categories, budgets, disabled, onType, onCategory, onTag, onAddTag }: {
  item: BillReviewItem;
  categories: CategoryItem[];
  budgets: Budget[];
  disabled: boolean;
  onType: (type: TransactionType) => void;
  onCategory: (category: string) => void;
  onTag: (tag: string) => void;
  onAddTag: (categoryId: string, tag: string) => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  const [tagText, setTagText] = useState('');
  const options = categories.filter(category => category.type === item.type);
  const selected = options.find(category => category.name === item.category);
  const tags = [...new Set([...(selected?.subTags ?? []), ...item.tags])].filter(Boolean);
  return (
    <section className="bill-classify" aria-label="收支分类与标签">
      <div className="bill-classify-row">
        <span>收支类型</span>
        <div className="bill-type-options" role="group" aria-label="收支类型">
          <button type="button" disabled={disabled} aria-pressed={item.type === 'expense'} onClick={() => onType('expense')}>支出</button>
          <button type="button" disabled={disabled || !!item.mergedItems} aria-pressed={item.type === 'income'} onClick={() => onType('income')}>收入</button>
        </div>
      </div>
      <label className="bill-classify-row">
        <span>{item.type === 'expense' ? '预算分类' : '收入分类'}</span>
        <select disabled={disabled} value={selected?.name ?? ''} onChange={event => onCategory(event.target.value)}>
          <option value="">请选择分类</option>
          {options.map(option => <option key={option.id} value={option.name}>
            {option.name}{item.type === 'expense' && budgets.some(b => b.category === option.name) ? ' · 有预算' : ''}
          </option>)}
        </select>
      </label>
      <div className="bill-classify-row bill-tag-row">
        <span>标签</span>
        <div className="bill-tag-options" role="group" aria-label="标签">
          {tags.length ? tags.map(tag => <button key={tag} type="button" disabled={disabled}
            aria-pressed={item.tags.includes(tag)} onClick={() => onTag(tag)}>{tag}</button>) :
            <span>{selected ? '此分类暂无标签' : '选分类后显示标签'}</span>}
          {selected && !adding && <button type="button" disabled={disabled}
            onClick={() => setAdding(true)}>＋ 新标签</button>}
        </div>
      </div>
      {selected && adding && <form className="bill-add-tag" onSubmit={async event => {
        event.preventDefault();
        const tag = tagText.trim();
        if (tag && !disabled && await onAddTag(selected.id, tag)) {
          setTagText('');
          setAdding(false);
        }
      }}>
        <input aria-label="新标签名称" autoFocus maxLength={30} value={tagText} disabled={disabled}
          placeholder="输入新标签" onChange={event => setTagText(event.target.value)} />
        <button type="submit" disabled={disabled || !tagText.trim()}>保存</button>
        <button type="button" disabled={disabled} onClick={() => setAdding(false)}>取消</button>
      </form>}
    </section>
  );
}

interface SwipeBillCardProps {
  item: BillReviewItem;
  possibleDuplicate: boolean;
  disabled: boolean;
  onDecision: (decision: 'saved' | 'skipped') => void;
  onEdit: () => void;
}

function SwipeBillCard({ item, possibleDuplicate, disabled, onDecision, onEdit }: SwipeBillCardProps) {
  const gesture = useRef<{ id: number; x: number; y: number; moved: boolean; horizontal?: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const threshold = 64;

  function finish(event: React.PointerEvent<HTMLButtonElement>, cancelled = false) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    gesture.current = null;
    setDrag(0);
    setDragging(false);
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const horizontal = start.horizontal ?? Math.abs(dx) > Math.abs(dy) * 1.15;
    suppressClick.current = start.moved || cancelled || Math.max(Math.abs(dx), Math.abs(dy)) >= 8;
    if (!cancelled && horizontal && Math.abs(dx) >= threshold) {
      onDecision(dx > 0 ? 'saved' : 'skipped');
    }
  }

  return (
    <button type="button" className="bill-card" disabled={disabled} data-dragging={dragging || undefined}
      style={{ '--bill-swipe': `${drag}px`, '--bill-tilt': `${drag / 23}deg` } as React.CSSProperties}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick.current = false;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const start = gesture.current;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!start.moved && Math.max(Math.abs(dx), Math.abs(dy)) >= 8) {
          start.moved = true;
          start.horizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
        }
        if (start.horizontal) { setDragging(true); setDrag(Math.max(-135, Math.min(dx, 135))); }
      }}
      onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
      onClick={event => {
        if (event.detail === 0 || !suppressClick.current) onEdit();
        suppressClick.current = false;
      }}>
      <span className="bill-card-source"><CreditCard size={15} />{SOURCE_LABELS[item.source]}{item.reviewOnly && ' · 退款待核对'}</span>
      <span className="bill-card-amount">¥{YUAN.format(item.amountCents / 100)}</span>
      <span className="bill-card-merchant">{item.merchant || item.description || '未提供交易对方'}</span>
      <span className="bill-card-when">{item.date}{item.time && ` ${item.time}`}</span>
      {!item.mergedItems && item.description && item.description !== item.merchant && <span className="bill-card-detail">{item.description}</span>}
      {item.reviewReason && <span className="bill-card-note">{item.reviewReason}</span>}
      {possibleDuplicate && <span className="bill-card-note">可能和账本里的记录重复，入账前请核对。</span>}
      {item.classificationConflict && <span className="bill-card-note">历史分类不一致，请核对分类和标签。</span>}
      <span className="bill-card-classification">
        <span>{item.reviewOnly ? '请核对原消费' : item.type === 'income' ? '收入' : '支出'}</span>
        {!item.reviewOnly && !item.mergedItems && <span><Pencil size={15} />编辑</span>}
      </span>
      {Math.abs(drag) > 20 && <span className="bill-swipe-label" aria-hidden="true" data-side={drag < 0 ? 'left' : 'right'}>
        {drag < 0 ? '跳过' : item.reviewOnly ? '需核对' : '入账'}
      </span>}
    </button>
  );
}

const BANK_FIELDS = [
  { key: 'date', label: '日期或交易时间', guess: /交易(日期|时间)|记账日期|入账日期|日期|date|time/i, required: true },
  { key: 'amount', label: '金额', guess: /^(交易|发生|本次)?金额|amount|借方发生额|支出金额|扣款金额/i, required: true },
  { key: 'description', label: '摘要或商家', guess: /商户|商家|摘要|交易对方|交易描述|备注|说明|description|merchant/i, required: true },
  { key: 'direction', label: '收支方向', guess: /收支|收\/支|方向|借贷标志|借贷标识|direction|debit.?credit/i, required: false },
  { key: 'transactionId', label: '交易流水号（选填）', guess: /交易单号|流水号|订单号|transaction.?id/i, required: false },
] as const;

function BankMappingForm({ table, busy, onSubmit }: {
  table: BankBillTable;
  busy: boolean;
  onSubmit: (mapping: BankBillMapping) => void;
}) {
  const fieldId = useId();
  const [remembered] = useState<Partial<BankBillMapping>>(() => {
    try { return JSON.parse(localStorage.getItem(`bill-column-mapping:${table.headerKey}`) ?? '{}') ?? {}; }
    catch { return {}; }
  });
  const [columns, setColumns] = useState(() => Object.fromEntries(BANK_FIELDS.map(field => {
    const stored = remembered[field.key];
    const found = table.headers.findIndex(header => field.guess.test(header));
    const index = Number.isInteger(stored) && stored! >= 0 && stored! < table.headers.length ? stored! : found;
    return [field.key, index < 0 ? '' : String(index)];
  })));
  const [amountMode, setAmountMode] = useState<BankBillMapping['amountMode']>(() => (
    remembered.amountMode === 'negative-expense' || remembered.amountMode === 'positive-expense' ? remembered.amountMode : undefined
  ));
  const [error, setError] = useState('');

  return (
    <form className="bill-fields" onSubmit={event => {
      event.preventDefault();
      const selected = Object.values(columns).filter(value => value !== '');
      if (new Set(selected).size !== selected.length) { setError('每个字段请选择不同的列。'); return; }
      setError('');
      onSubmit({
        date: Number(columns.date),
        amount: Number(columns.amount),
        description: Number(columns.description),
        direction: columns.direction === '' ? undefined : Number(columns.direction),
        transactionId: columns.transactionId === '' ? undefined : Number(columns.transactionId),
        amountMode: columns.direction === '' ? amountMode : undefined,
      });
    }}>
      {BANK_FIELDS.map(field => (
        <label key={field.key} className="bill-label">
          <span id={`${fieldId}-${field.key}`}>{field.label}</span>
          <select aria-labelledby={`${fieldId}-${field.key}`} required={field.required} disabled={busy} value={columns[field.key]} onChange={event => setColumns({ ...columns, [field.key]: event.target.value })}>
            <option value="">{field.key === 'direction' ? '通过金额正负判断' : field.required ? '选择对应列' : '无对应列'}</option>
            {table.headers.map((name, index) => <option key={index} value={index}>{name || `第 ${index + 1} 列`}</option>)}
          </select>
        </label>
      ))}
      {columns.direction === '' && (
        <label className="bill-label">
          <span id={`${fieldId}-amount-mode`}>支出金额的写法</span>
          <select aria-labelledby={`${fieldId}-amount-mode`} required disabled={busy} value={amountMode || ''} onChange={event => setAmountMode(event.target.value as BankBillMapping['amountMode'])}>
            <option value="">选择支出的正负号</option>
            <option value="negative-expense">负数表示支出</option>
            <option value="positive-expense">正数表示支出</option>
          </select>
        </label>
      )}
      {error && <p className="bill-alert" role="alert">{error}</p>}
      <button type="submit" className="bill-action bill-primary" disabled={busy}>{busy ? '正在识别…' : '确认并识别'}</button>
    </form>
  );
}

function DraftEditor({ item, categories, busy, error, onClose, onSubmit }: {
  item: BillReviewItem;
  categories: CategoryItem[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (item: BillReviewItem) => void;
}) {
  const titleId = useId();
  const [amount, setAmount] = useState((item.amountCents / 100).toFixed(2));
  const [date, setDate] = useState(item.date);
  const [time, setTime] = useState(item.time);
  const [merchant, setMerchant] = useState(item.merchant);
  const [description, setDescription] = useState(item.description);
  const expenseCategories = categories.filter(category => category.type === item.type);
  const [category, setCategory] = useState(expenseCategories.some(candidate => candidate.name === item.category) ? item.category : '');
  const [validation, setValidation] = useState('');

  return (
    <div className="bill-sheet-scrim" onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <form className="bill-edit" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={event => {
        event.preventDefault();
        const decimal = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(amount.trim());
        const cents = decimal ? Number(decimal[1]) * 100 + Number((decimal[2] ?? '').padEnd(2, '0')) : 0;
        if (!Number.isSafeInteger(cents) || cents <= 0) { setValidation('请输入大于零的金额，最多两位小数。'); return; }
        setValidation('');
        onSubmit({
          ...item, date, time: time.length === 5 ? `${time}:00` : time,
          amountCents: cents, merchant: merchant.trim(), description: description.trim(), category,
          tags: category === item.category ? item.tags : [],
        });
      }}>
        <header className="bill-edit-header">
          <h2 id={titleId}>编辑账单卡片</h2>
          <button autoFocus type="button" className="bill-icon-action" aria-label="关闭编辑" disabled={busy} onClick={onClose}><X size={21} /></button>
        </header>
        <div className="bill-fields">
          <label className="bill-label">金额（元）<input inputMode="decimal" required value={amount} onChange={event => setAmount(event.target.value)} disabled={busy} /></label>
          <div className="bill-field-pair">
            <label className="bill-label">日期<input type="date" required value={date} onChange={event => setDate(event.target.value)} disabled={busy} /></label>
            <label className="bill-label">时间<input type="time" step="1" value={time} onChange={event => setTime(event.target.value)} disabled={busy} /></label>
          </div>
          <label className="bill-label"><span id={`${titleId}-category`}>{item.type === 'income' ? '收入分类' : '预算分类'}</span><select aria-labelledby={`${titleId}-category`} value={category} onChange={event => setCategory(event.target.value)} disabled={busy}>
            <option value="">选择分类</option>
            {expenseCategories.map(candidate => <option key={candidate.id} value={candidate.name}>{candidate.name}</option>)}
          </select></label>
          <label className="bill-label">交易对方<input value={merchant} onChange={event => setMerchant(event.target.value)} disabled={busy} /></label>
          <label className="bill-label">备注<textarea value={description} onChange={event => setDescription(event.target.value)} disabled={busy} /></label>
        </div>
        {(validation || error) && <p className="bill-alert" role="alert">{validation || error}</p>}
        <button type="submit" className="bill-action bill-primary" disabled={busy}>{busy ? '正在保存…' : '应用修改'}</button>
      </form>
    </div>
  );
}
