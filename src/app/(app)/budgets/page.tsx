// src/app/(app)/budgets/page.tsx
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useSourceFilter } from '@/context/SourceFilterContext';
import { currency, titleCase } from '@/lib/format';
import { Button, Card, EmptyState, Input, PageHeader, Select } from '@/components/ui';

type Budget = {
  id: string;
  category: string;
  monthly_limit: number;
  effective_from: string;
  effective_to: string | null;
};

type Txn = {
  category: string | null;
  amount: number;
  is_transfer: boolean | null;
  txn_date: string;
  institution_name: string | null;
};

export default function Budgets() {
  const { selectedInstitutions } = useSourceFilter();
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [loading, setLoading] = useState(true);
  const [newCategory, setNewCategory] = useState('');
  const [newLimit, setNewLimit] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const [budgetsResult, txnsResult] = await Promise.all([
      supabase.from('budgets').select('id, category, monthly_limit, effective_from, effective_to').order('category'),
      supabase
        .from('transactions')
        .select('category, amount, is_transfer, txn_date, institution_name')
        .eq('is_excluded', false),
    ]);
    if (!budgetsResult.error && budgetsResult.data) setBudgets(budgetsResult.data as Budget[]);
    if (!txnsResult.error && txnsResult.data) setTxns(txnsResult.data as Txn[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredTxns = useMemo(() => {
    if (selectedInstitutions.length === 0) return txns;
    return txns.filter((t) => t.institution_name && selectedInstitutions.includes(t.institution_name));
  }, [txns, selectedInstitutions]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    filteredTxns.forEach((t) => set.add(t.category ? titleCase(t.category) : 'Uncategorized'));
    return Array.from(set).sort();
  }, [filteredTxns]);

  const monthStart = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }, []);

  const spendByCategory = useMemo(() => {
    const map = new Map<string, number>();
    filteredTxns
      .filter((t) => t.amount > 0 && !t.is_transfer && new Date(t.txn_date) >= monthStart)
      .forEach((t) => {
        const cat = t.category ? titleCase(t.category) : 'Uncategorized';
        map.set(cat, (map.get(cat) || 0) + t.amount);
      });
    return map;
  }, [filteredTxns, monthStart]);

  const availableForNew = useMemo(() => {
    const existing = new Set(budgets.map((b) => b.category));
    return categories.filter((c) => !existing.has(c));
  }, [categories, budgets]);

  const handleAdd = async () => {
    if (!newCategory || !newLimit) return;
    setSaving(true);
    const { error } = await supabase.from('budgets').insert({
      category: newCategory,
      monthly_limit: parseFloat(newLimit),
      effective_from: monthStart.toISOString().slice(0, 10),
    });
    setSaving(false);
    if (!error) {
      setNewCategory('');
      setNewLimit('');
      load();
    }
  };

  const handleDelete = async (id: string) => {
    await supabase.from('budgets').delete().eq('id', id);
    setBudgets((prev) => prev.filter((b) => b.id !== id));
  };

  return (
    <main className="min-h-screen bg-brand-base text-brand-text p-6 md:p-10 pb-28">
      <div className="max-w-3xl mx-auto flex flex-col gap-6">
        <PageHeader title="Budgets" subtitle="Set monthly limits per category and track spend against them." />

        <Card className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-brand-neutral">Add a budget</h2>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-3">
            <Select value={newCategory} onChange={(e) => setNewCategory(e.target.value)}>
              <option value="">Select category...</option>
              {availableForNew.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Input
              type="number"
              placeholder="Monthly limit $"
              value={newLimit}
              onChange={(e) => setNewLimit(e.target.value)}
            />
            <Button variant="primary" onClick={handleAdd} disabled={saving || !newCategory || !newLimit}>
              Add
            </Button>
          </div>
        </Card>

        {loading ? (
          <p className="text-brand-neutral">Loading budgets...</p>
        ) : budgets.length === 0 ? (
          <EmptyState>No budgets yet. Add one above to start tracking spend against a limit.</EmptyState>
        ) : (
          <div className="flex flex-col gap-3">
            {budgets.map((b) => {
              const spend = spendByCategory.get(b.category) || 0;
              const pct = Math.min(100, (spend / b.monthly_limit) * 100);
              const over = spend > b.monthly_limit;
              return (
                <Card key={b.id}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium text-brand-text">{b.category}</span>
                    <div className="flex items-center gap-3">
                      <span className={`font-mono text-sm ${over ? 'text-brand-loss' : 'text-brand-neutral'}`}>
                        {currency(spend)} / {currency(b.monthly_limit)}
                      </span>
                      <button
                        onClick={() => handleDelete(b.id)}
                        className="text-xs text-brand-neutral hover:text-brand-loss transition-colors"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-brand-border overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${over ? 'bg-brand-loss' : 'bg-brand-accent'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
