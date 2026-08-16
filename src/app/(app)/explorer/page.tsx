// src/app/(app)/explorer/page.tsx
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { supabase } from '@/lib/supabase';
import { useSourceFilter } from '@/context/SourceFilterContext';
import { theme } from '@/lib/theme';
import { currency, titleCase } from '@/lib/format';
import { Card, EmptyState, Input, PageHeader, Pill, Select } from '@/components/ui';
import { TransactionEditModal, type EditableTxn } from '@/components/TransactionEditModal';

type Txn = {
  id: string;
  txn_date: string;
  description: string;
  merchant: string | null;
  category: string | null;
  amount: number;
  account: string;
  institution_name: string | null;
  is_transfer: boolean | null;
  is_excluded: boolean | null;
  household_member: string | null;
  tags: string[] | null;
};

type DatePreset = 'this_month' | 'last_month' | 'last_90' | 'ytd' | 'all' | 'custom';
type GroupMode = 'none' | 'category' | 'merchant' | 'month' | 'account' | 'member';
type TypeFilter = 'all' | 'income' | 'expense' | 'transfer';

const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  this_month: 'This Month',
  last_month: 'Last Month',
  last_90: 'Last 90 Days',
  ytd: 'YTD',
  all: 'All Time',
  custom: 'Custom',
};

function presetRange(preset: DatePreset): { start: Date | null; end: Date | null } {
  const now = new Date();
  switch (preset) {
    case 'this_month':
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: null };
    case 'last_month':
      return {
        start: new Date(now.getFullYear(), now.getMonth() - 1, 1),
        end: new Date(now.getFullYear(), now.getMonth(), 0),
      };
    case 'last_90':
      return { start: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000), end: null };
    case 'ytd':
      return { start: new Date(now.getFullYear(), 0, 1), end: null };
    case 'all':
    default:
      return { start: null, end: null };
  }
}

export default function Explorer() {
  const { selectedInstitutions, setAvailableInstitutions, selectedMembers, setAvailableMembers } = useSourceFilter();
  const [allTxns, setAllTxns] = useState<Txn[]>([]);
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [preset, setPreset] = useState<DatePreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [account, setAccount] = useState('all');
  const [category, setCategory] = useState('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [search, setSearch] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [groupMode, setGroupMode] = useState<GroupMode>('none');
  const [visibleCount, setVisibleCount] = useState(100);
  const [editingTxn, setEditingTxn] = useState<Txn | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [txnsResult, membersResult] = await Promise.all([
        supabase
          .from('transactions')
          .select(
            'id, txn_date, description, merchant, category, amount, account, institution_name, is_transfer, is_excluded, household_member, tags',
          )
          .eq('is_excluded', false)
          .order('txn_date', { ascending: false }),
        supabase.from('household_members').select('user_id, display_name'),
      ]);

      if (!txnsResult.error && txnsResult.data) {
        setAllTxns(txnsResult.data as Txn[]);
        const insts = Array.from(
          new Set((txnsResult.data as Txn[]).map((t) => t.institution_name).filter(Boolean)),
        ) as string[];
        setAvailableInstitutions(insts);
      }
      if (!membersResult.error && membersResult.data) {
        const opts = membersResult.data.map((m: any) => ({ id: m.user_id, name: m.display_name }));
        setMembers(opts);
        setAvailableMembers(opts);
      }
      setLoading(false);
    })();
  }, [setAvailableInstitutions, setAvailableMembers]);

  const txns = useMemo(() => {
    return allTxns.filter((t) => {
      if (selectedInstitutions.length > 0 && (!t.institution_name || !selectedInstitutions.includes(t.institution_name))) {
        return false;
      }
      if (selectedMembers.length > 0 && (!t.household_member || !selectedMembers.includes(t.household_member))) {
        return false;
      }
      return true;
    });
  }, [allTxns, selectedInstitutions, selectedMembers]);

  const accounts = useMemo(
    () => Array.from(new Set(txns.map((t) => t.account).filter(Boolean))).sort(),
    [txns],
  );
  const categories = useMemo(() => {
    const set = new Set<string>();
    txns.forEach((t) => set.add(t.category ? titleCase(t.category) : 'Uncategorized'));
    return Array.from(set).sort();
  }, [txns]);

  const { start: presetStart, end: presetEnd } = useMemo(() => presetRange(preset), [preset]);
  const effectiveStart = preset === 'custom' ? (customStart ? new Date(customStart) : null) : presetStart;
  const effectiveEnd = preset === 'custom' ? (customEnd ? new Date(customEnd) : null) : presetEnd;

  const filtered = useMemo(() => {
    return txns.filter((t) => {
      const d = new Date(t.txn_date);
      if (effectiveStart && d < effectiveStart) return false;
      if (effectiveEnd && d > effectiveEnd) return false;
      if (account !== 'all' && t.account !== account) return false;
      const cat = t.category ? titleCase(t.category) : 'Uncategorized';
      if (category !== 'all' && cat !== category) return false;
      if (typeFilter === 'income' && !(t.amount < 0 && !t.is_transfer)) return false;
      if (typeFilter === 'expense' && !(t.amount > 0 && !t.is_transfer)) return false;
      if (typeFilter === 'transfer' && !t.is_transfer) return false;
      if (minAmount && Math.abs(t.amount) < parseFloat(minAmount)) return false;
      if (maxAmount && Math.abs(t.amount) > parseFloat(maxAmount)) return false;
      if (search) {
        const haystack = `${t.description} ${t.merchant || ''}`.toLowerCase();
        if (!haystack.includes(search.toLowerCase())) return false;
      }
      return true;
    });
  }, [txns, effectiveStart, effectiveEnd, account, category, typeFilter, minAmount, maxAmount, search]);

  const totals = useMemo(() => {
    const income = filtered.filter((t) => t.amount < 0 && !t.is_transfer).reduce((s, t) => s + Math.abs(t.amount), 0);
    const expenses = filtered.filter((t) => t.amount > 0 && !t.is_transfer).reduce((s, t) => s + t.amount, 0);
    return { income, expenses, net: income - expenses };
  }, [filtered]);

  const memberName = (id: string | null) => (id && members.find((m) => m.id === id)?.name) || 'Unassigned';

  const grouped = useMemo(() => {
    if (groupMode === 'none') return null;
    const map = new Map<string, { total: number; count: number }>();
    filtered
      .filter((t) => !t.is_transfer)
      .forEach((t) => {
        let key: string;
        if (groupMode === 'category') key = t.category ? titleCase(t.category) : 'Uncategorized';
        else if (groupMode === 'merchant') key = t.merchant || t.description;
        else if (groupMode === 'account') key = t.account;
        else if (groupMode === 'member') key = memberName(t.household_member);
        else key = new Date(t.txn_date).toLocaleString('en-US', { month: 'short', year: 'numeric' });

        const existing = map.get(key) || { total: 0, count: 0 };
        existing.total += t.amount;
        existing.count += 1;
        map.set(key, existing);
      });
    return Array.from(map.entries())
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  }, [filtered, groupMode]);

  const trendData = useMemo(() => {
    const map = new Map<string, { expenses: number; income: number }>();
    filtered
      .filter((t) => !t.is_transfer)
      .forEach((t) => {
        const key = new Date(t.txn_date).toLocaleString('en-US', { month: 'short', year: '2-digit' });
        const existing = map.get(key) || { expenses: 0, income: 0 };
        if (t.amount > 0) existing.expenses += t.amount;
        else existing.income += Math.abs(t.amount);
        map.set(key, existing);
      });
    return Array.from(map.entries())
      .map(([name, v]) => ({ name, expenses: Math.round(v.expenses * 100) / 100 }))
      .reverse();
  }, [filtered]);

  const handleTxnSaved = (updated: EditableTxn) => {
    setAllTxns((prev) =>
      updated.is_excluded
        ? prev.filter((t) => t.id !== updated.id)
        : prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)),
    );
  };

  const resetFilters = () => {
    setPreset('all');
    setCustomStart('');
    setCustomEnd('');
    setAccount('all');
    setCategory('all');
    setTypeFilter('all');
    setSearch('');
    setMinAmount('');
    setMaxAmount('');
    setGroupMode('none');
  };

  return (
    <main className="min-h-screen bg-brand-base text-brand-text p-6 md:p-10 pb-28">
      <div className="max-w-6xl mx-auto flex flex-col gap-6">
        <PageHeader title="Explorer" subtitle="Every transaction, every bank, fully filterable." />

        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {(['this_month', 'last_month', 'last_90', 'ytd', 'all', 'custom'] as DatePreset[]).map((p) => (
              <Pill key={p} active={preset === p} onClick={() => setPreset(p)}>
                {DATE_PRESET_LABELS[p]}
              </Pill>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex gap-3">
              <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
              <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Select value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="all">All accounts</option>
              {accounts.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}>
              <option value="all">Income + Expense</option>
              <option value="income">Income only</option>
              <option value="expense">Expense only</option>
              <option value="transfer">Transfers only</option>
            </Select>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Input
              type="text"
              placeholder="Search description/merchant..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="col-span-2"
            />
            <Input type="number" placeholder="Min $" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} />
            <Input type="number" placeholder="Max $" value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)} />
          </div>

          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-brand-neutral">Group by:</span>
              {(['none', 'category', 'merchant', 'month', 'account', 'member'] as GroupMode[]).map((g) => (
                <Pill key={g} active={groupMode === g} onClick={() => setGroupMode(g)}>
                  {g === 'none' ? 'None' : titleCase(g)}
                </Pill>
              ))}
            </div>
            <button onClick={resetFilters} className="text-xs text-brand-neutral hover:text-brand-text underline transition-colors">
              Reset filters
            </button>
          </div>
        </Card>

        {loading ? (
          <p className="text-brand-neutral">Loading transactions...</p>
        ) : (
          <>
            <section className="grid grid-cols-3 gap-3">
              <div className="bg-brand-surface rounded-xl p-4 border border-brand-border-soft">
                <p className="text-xs text-brand-neutral mb-1">Income</p>
                <p className="text-lg font-mono font-semibold text-brand-accent">{currency(totals.income)}</p>
              </div>
              <div className="bg-brand-surface rounded-xl p-4 border border-brand-border-soft">
                <p className="text-xs text-brand-neutral mb-1">Expenses</p>
                <p className="text-lg font-mono font-semibold text-brand-loss">{currency(totals.expenses)}</p>
              </div>
              <div className="bg-brand-surface rounded-xl p-4 border border-brand-border-soft">
                <p className="text-xs text-brand-neutral mb-1">Net</p>
                <p className={`text-lg font-mono font-semibold ${totals.net >= 0 ? 'text-brand-accent' : 'text-brand-loss'}`}>{currency(totals.net)}</p>
              </div>
            </section>

            {trendData.length > 1 && (
              <Card>
                <h2 className="text-sm font-semibold mb-4 text-brand-neutral">Spending trend (filtered)</h2>
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={trendData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={theme.border} vertical={false} />
                    <XAxis dataKey="name" stroke={theme.neutral} fontSize={11} />
                    <YAxis stroke={theme.neutral} fontSize={11} tickFormatter={(v) => `$${v}`} />
                    <Tooltip
                      formatter={(v: any) => currency(Number(v) || 0)}
                      contentStyle={{ background: theme.surfaceRaised, border: `1px solid ${theme.accent}33`, borderRadius: 8, color: theme.text }}
                      labelStyle={{ color: theme.text }}
                      cursor={{ fill: theme.borderSoft }}
                    />
                    <Bar dataKey="expenses" fill={theme.loss} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
            )}

            {grouped && (
              <Card>
                <h2 className="text-sm font-semibold mb-4 text-brand-neutral">Grouped by {titleCase(groupMode)}</h2>
                <div className="flex flex-col gap-2">
                  {grouped.map((g) => (
                    <div key={g.name} className="flex items-center justify-between py-2 border-b border-brand-border-soft">
                      <div>
                        <p className="text-sm">{g.name}</p>
                        <p className="text-xs text-brand-neutral">{g.count} transaction{g.count !== 1 ? 's' : ''}</p>
                      </div>
                      <p className={`font-mono text-sm ${g.total > 0 ? 'text-brand-loss' : 'text-brand-accent'}`}>
                        {g.total > 0 ? '-' : '+'}{currency(Math.abs(g.total))}
                      </p>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <Card>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-brand-neutral">
                  {filtered.length} transaction{filtered.length !== 1 ? 's' : ''}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-brand-neutral border-b border-brand-border">
                      <th className="pb-2 pr-4 font-medium">Date</th>
                      <th className="pb-2 pr-4 font-medium">Description</th>
                      <th className="pb-2 pr-4 font-medium">Category</th>
                      <th className="pb-2 pr-4 font-medium">Bank</th>
                      <th className="pb-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, visibleCount).map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => setEditingTxn(t)}
                        className="border-b border-brand-border-soft hover:bg-brand-surface-raised transition-colors cursor-pointer"
                      >
                        <td className="py-2 pr-4 text-brand-neutral whitespace-nowrap">
                          {new Date(t.txn_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })}
                        </td>
                        <td className="py-2 pr-4">{t.merchant || t.description}</td>
                        <td className="py-2 pr-4 text-brand-neutral">{t.category ? titleCase(t.category) : 'Uncategorized'}</td>
                        <td className="py-2 pr-4 text-brand-neutral text-xs">{t.institution_name || '—'}</td>
                        <td className={`py-2 text-right font-mono whitespace-nowrap ${t.amount < 0 ? 'text-brand-accent' : 'text-brand-text'}`}>
                          {t.amount < 0 ? '+' : '-'}{currency(Math.abs(t.amount))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filtered.length === 0 && <EmptyState>No transactions match your filters.</EmptyState>}
                {filtered.length > visibleCount && (
                  <button
                    onClick={() => setVisibleCount((c) => c + 100)}
                    className="w-full mt-4 py-2.5 rounded-lg border border-brand-border text-brand-neutral hover:text-brand-text hover:border-brand-accent/40 text-sm transition-all"
                  >
                    Load more ({filtered.length - visibleCount} remaining)
                  </button>
                )}
              </div>
            </Card>
          </>
        )}
      </div>

      <TransactionEditModal txn={editingTxn} onClose={() => setEditingTxn(null)} onSaved={handleTxnSaved} />
    </main>
  );
}
