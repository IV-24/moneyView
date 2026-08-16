// src/app/(app)/reports/page.tsx
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSourceFilter } from '@/context/SourceFilterContext';
import { currency, titleCase } from '@/lib/format';
import { Button, Card, EmptyState, PageHeader, Pill } from '@/components/ui';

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
};

type DatePreset = 'last_90' | 'last_180' | 'ytd' | 'all';

const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  last_90: 'Last 90 Days',
  last_180: 'Last 6 Months',
  ytd: 'YTD',
  all: 'All Time',
};

function presetStart(preset: DatePreset): Date | null {
  const now = new Date();
  switch (preset) {
    case 'last_90':
      return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    case 'last_180':
      return new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
    case 'ytd':
      return new Date(now.getFullYear(), 0, 1);
    case 'all':
    default:
      return null;
  }
}

type RecurringCharge = {
  name: string;
  category: string | null;
  amount: number;
  count: number;
  lastDate: string;
};

// Groups by normalized merchant/description + a $1-rounded amount bucket
// (tolerant of small fee variance), then keeps groups that occur 3+ times
// at a roughly monthly cadence (20-40 day average gap between charges).
function detectRecurring(txns: Txn[]): RecurringCharge[] {
  const groups = new Map<string, Txn[]>();
  txns
    .filter((t) => t.amount > 0 && !t.is_transfer)
    .forEach((t) => {
      const name = (t.merchant || t.description).trim().toLowerCase();
      const amountBucket = Math.round(t.amount);
      const key = `${name}::${amountBucket}`;
      groups.set(key, [...(groups.get(key) || []), t]);
    });

  const recurring: RecurringCharge[] = [];
  groups.forEach((group) => {
    if (group.length < 3) return;
    const sorted = [...group].sort((a, b) => new Date(a.txn_date).getTime() - new Date(b.txn_date).getTime());
    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const days =
        (new Date(sorted[i].txn_date).getTime() - new Date(sorted[i - 1].txn_date).getTime()) / (1000 * 60 * 60 * 24);
      gaps.push(days);
    }
    const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
    if (avgGap < 20 || avgGap > 40) return;
    const last = sorted[sorted.length - 1];
    recurring.push({
      name: last.merchant || last.description,
      category: last.category,
      amount: last.amount,
      count: group.length,
      lastDate: last.txn_date,
    });
  });

  return recurring.sort((a, b) => b.amount - a.amount);
}

function downloadCsv(txns: Txn[]) {
  const escape = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const header = ['Date', 'Description', 'Merchant', 'Category', 'Account', 'Institution', 'Amount'];
  const rows = txns.map((t) => [
    t.txn_date,
    escape(t.description),
    escape(t.merchant || ''),
    t.category ? titleCase(t.category) : 'Uncategorized',
    escape(t.account),
    t.institution_name || '',
    t.amount.toFixed(2),
  ]);
  const csv = [header, ...rows].map((r) => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `money-view-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function Reports() {
  const { selectedInstitutions } = useSourceFilter();
  const [allTxns, setAllTxns] = useState<Txn[]>([]);
  const [loading, setLoading] = useState(true);
  const [preset, setPreset] = useState<DatePreset>('all');

  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('transactions')
        .select('id, txn_date, description, merchant, category, amount, account, institution_name, is_transfer')
        .eq('is_excluded', false)
        .order('txn_date', { ascending: false });
      if (!error && data) setAllTxns(data as Txn[]);
      setLoading(false);
    })();
  }, []);

  const filtered = useMemo(() => {
    const start = presetStart(preset);
    return allTxns.filter((t) => {
      if (selectedInstitutions.length > 0 && (!t.institution_name || !selectedInstitutions.includes(t.institution_name))) {
        return false;
      }
      if (start && new Date(t.txn_date) < start) return false;
      return true;
    });
  }, [allTxns, selectedInstitutions, preset]);

  const recurring = useMemo(() => detectRecurring(filtered), [filtered]);
  const monthlyRecurringTotal = useMemo(() => recurring.reduce((sum, r) => sum + r.amount, 0), [recurring]);

  return (
    <main className="min-h-screen bg-brand-base text-brand-text p-6 md:p-10 pb-28">
      <div className="max-w-6xl mx-auto flex flex-col gap-6">
        <PageHeader title="Reports" subtitle="Recurring charges detected from your history, and CSV export." />

        <Card className="flex flex-wrap gap-2">
          {(Object.keys(DATE_PRESET_LABELS) as DatePreset[]).map((p) => (
            <Pill key={p} active={preset === p} onClick={() => setPreset(p)}>
              {DATE_PRESET_LABELS[p]}
            </Pill>
          ))}
        </Card>

        {loading ? (
          <p className="text-brand-neutral">Loading transactions...</p>
        ) : (
          <>
            <Card>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-brand-text">Recurring &amp; subscriptions</h2>
                {recurring.length > 0 && (
                  <span className="text-sm font-mono text-brand-neutral">
                    ~{currency(monthlyRecurringTotal)}/mo
                  </span>
                )}
              </div>
              {recurring.length === 0 ? (
                <EmptyState>
                  No recurring charges detected yet. This looks for charges to the same merchant, for close to the
                  same amount, roughly every month — it needs a few months of history to find a pattern.
                </EmptyState>
              ) : (
                <div className="flex flex-col gap-2">
                  {recurring.map((r) => (
                    <div
                      key={`${r.name}-${r.amount}`}
                      className="flex items-center justify-between py-2 border-b border-brand-border-soft last:border-0"
                    >
                      <div>
                        <p className="text-sm text-brand-text">{r.name}</p>
                        <p className="text-xs text-brand-neutral">
                          {r.category ? titleCase(r.category) : 'Uncategorized'} · {r.count} charges · last{' '}
                          {new Date(r.lastDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </p>
                      </div>
                      <span className="font-mono text-sm text-brand-loss">{currency(r.amount)}/mo</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-brand-text mb-1">Export</h2>
                <p className="text-sm text-brand-neutral">
                  Download the {filtered.length} transaction{filtered.length !== 1 ? 's' : ''} matching the date range
                  and source filter above as CSV.
                </p>
              </div>
              <Button variant="primary" onClick={() => downloadCsv(filtered)} disabled={filtered.length === 0}>
                Download CSV
              </Button>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
