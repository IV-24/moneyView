// src/app/(app)/dashboard/page.tsx
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Sankey, Rectangle, Layer,
} from 'recharts';
import { supabase } from '@/lib/supabase';
import { useSourceFilter } from '@/context/SourceFilterContext';
import { theme } from '@/lib/theme';
import { currency, titleCase } from '@/lib/format';
import { Card, EmptyState, Input, Select } from '@/components/ui';
import { TransactionEditModal, type EditableTxn } from '@/components/TransactionEditModal';
import { RealEstateSection, type Property } from '@/components/RealEstateSection';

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

type Account = {
  account_id: string;
  name: string;
  type: string;
  subtype: string | null;
  current_balance: number | null;
  available_balance: number | null;
  credit_limit: number | null;
  institution_name: string | null;
};

// Balances count toward net worth as assets; these count against it as debt.
const LIABILITY_TYPES = new Set(['credit', 'loan']);

type Holding = {
  account_id: string;
  security_id: string;
  quantity: number;
  institution_value: number | null;
  cost_basis: number | null;
  securities: { name: string | null; ticker_symbol: string | null } | null;
};

export default function Dashboard() {
  const router = useRouter();
  const { selectedInstitutions, setAvailableInstitutions, selectedMembers, setAvailableMembers } = useSourceFilter();
  const [allTxns, setAllTxns] = useState<Txn[]>([]);
  const [allAccounts, setAllAccounts] = useState<Account[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [editingTxn, setEditingTxn] = useState<Txn | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [txnsResult, accountsResult, propertiesResult, holdingsResult, membersResult] = await Promise.all([
        supabase
          .from('transactions')
          .select(
            'id, txn_date, description, merchant, category, amount, account, institution_name, is_transfer, is_excluded, household_member, tags',
          )
          .eq('is_excluded', false)
          .order('txn_date', { ascending: false }),
        supabase
          .from('accounts')
          .select('account_id, name, type, subtype, current_balance, available_balance, credit_limit, institution_name'),
        supabase
          .from('properties')
          .select('id, address, property_type, purchase_price, purchase_date, current_value, value_source, value_updated_at, mortgage_balance, notes'),
        supabase
          .from('investment_holdings')
          .select('account_id, security_id, quantity, institution_value, cost_basis, securities(name, ticker_symbol)'),
        supabase.from('household_members').select('user_id, display_name'),
      ]);

      if (!txnsResult.error && txnsResult.data) {
        setAllTxns(txnsResult.data as Txn[]);
        const insts = Array.from(
          new Set((txnsResult.data as Txn[]).map((t) => t.institution_name).filter(Boolean)),
        ) as string[];
        setAvailableInstitutions(insts);
      }
      if (!accountsResult.error && accountsResult.data) {
        setAllAccounts(accountsResult.data as Account[]);
      }
      if (!propertiesResult.error && propertiesResult.data) {
        setProperties(propertiesResult.data as Property[]);
      }
      if (!holdingsResult.error && holdingsResult.data) {
        setHoldings(holdingsResult.data as unknown as Holding[]);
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

  const accounts = useMemo(() => {
    if (selectedInstitutions.length === 0) return allAccounts;
    return allAccounts.filter((a) => a.institution_name && selectedInstitutions.includes(a.institution_name));
  }, [allAccounts, selectedInstitutions]);

  const netWorth = useMemo(() => {
    const accountsTotal = accounts.reduce((sum, a) => {
      const balance = a.current_balance ?? 0;
      return sum + (LIABILITY_TYPES.has(a.type) ? -balance : balance);
    }, 0);
    const propertiesTotal = properties.reduce((sum, p) => sum + p.current_value - (p.mortgage_balance || 0), 0);
    return accountsTotal + propertiesTotal;
  }, [accounts, properties]);

  const accountsByInstitution = useMemo(() => {
    const map = new Map<string, Account[]>();
    accounts.forEach((a) => {
      const key = a.institution_name || 'Other';
      map.set(key, [...(map.get(key) || []), a]);
    });
    return Array.from(map.entries());
  }, [accounts]);

  const now = useMemo(() => new Date(), []);
  const monthStart = useMemo(() => new Date(now.getFullYear(), now.getMonth(), 1), [now]);
  const monthTxns = useMemo(
    () => txns.filter((t) => new Date(t.txn_date) >= monthStart),
    [txns, monthStart],
  );

  const income = useMemo(
    () =>
      monthTxns
        .filter((t) => t.amount < 0 && !t.is_transfer)
        .reduce((sum, t) => sum + Math.abs(t.amount), 0),
    [monthTxns],
  );
  const expenses = useMemo(
    () =>
      monthTxns
        .filter((t) => t.amount > 0 && !t.is_transfer)
        .reduce((sum, t) => sum + t.amount, 0),
    [monthTxns],
  );
  const net = income - expenses;

  const categoryData = useMemo(() => {
    const map = new Map<string, number>();
    monthTxns
      .filter((t) => t.amount > 0 && !t.is_transfer)
      .forEach((t) => {
        const cat = t.category ? titleCase(t.category) : 'Uncategorized';
        map.set(cat, (map.get(cat) || 0) + t.amount);
      });
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value);
  }, [monthTxns]);

  const sankeyData = useMemo(() => {
    if (categoryData.length === 0 || income === 0) return null;
    const nodes = [{ name: 'Income' }, ...categoryData.map((c) => ({ name: c.name }))];
    const links = categoryData.map((c, i) => ({
      source: 0,
      target: i + 1,
      value: c.value,
    }));
    if (net > 0) {
      nodes.push({ name: 'Savings' });
      links.push({ source: 0, target: nodes.length - 1, value: Math.round(net * 100) / 100 });
    }
    return { nodes, links };
  }, [categoryData, income, net]);

  const byPerson = useMemo(() => {
    const map = new Map<string, number>();
    monthTxns
      .filter((t) => t.amount > 0 && !t.is_transfer)
      .forEach((t) => {
        const name = members.find((m) => m.id === t.household_member)?.name || 'Unassigned';
        map.set(name, (map.get(name) || 0) + t.amount);
      });
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [monthTxns, members]);

  const topHoldings = useMemo(() => {
    const rows = holdings.map((h) => {
      const value = h.institution_value ?? 0;
      const gain = h.cost_basis != null ? value - h.cost_basis : null;
      const gainPct = h.cost_basis != null && h.cost_basis > 0 ? (gain! / h.cost_basis) * 100 : null;
      return {
        id: `${h.account_id}-${h.security_id}`,
        label: h.securities?.ticker_symbol || h.securities?.name || h.security_id,
        value,
        gain,
        gainPct,
      };
    });
    return rows.sort((a, b) => b.value - a.value).slice(0, 5);
  }, [holdings]);

  const investmentTotals = useMemo(() => {
    const withBasis = holdings.filter((h) => h.cost_basis != null);
    const costBasisTotal = withBasis.reduce((sum, h) => sum + (h.cost_basis || 0), 0);
    const valueOfBasisHoldings = withBasis.reduce((sum, h) => sum + (h.institution_value ?? 0), 0);
    const portfolioValue = holdings.reduce((sum, h) => sum + (h.institution_value ?? 0), 0);
    const gain = valueOfBasisHoldings - costBasisTotal;
    const gainPct = costBasisTotal > 0 ? (gain / costBasisTotal) * 100 : 0;
    return { portfolioValue, gain, gainPct };
  }, [holdings]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    txns.forEach((t) => set.add(t.category ? titleCase(t.category) : 'Uncategorized'));
    return Array.from(set).sort();
  }, [txns]);

  const filteredTxns = useMemo(() => {
    return txns.filter((t) => {
      const cat = t.category ? titleCase(t.category) : 'Uncategorized';
      if (categoryFilter !== 'all' && cat !== categoryFilter) return false;
      if (!search) return true;
      const haystack = `${t.description} ${t.merchant || ''}`.toLowerCase();
      return haystack.includes(search.toLowerCase());
    });
  }, [txns, search, categoryFilter]);

  const handleTxnSaved = (updated: EditableTxn) => {
    setAllTxns((prev) =>
      updated.is_excluded
        ? prev.filter((t) => t.id !== updated.id)
        : prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)),
    );
  };

  return (
    <main className="min-h-screen bg-brand-base text-brand-text p-6 md:p-10 pb-28">
      <div className="max-w-6xl mx-auto flex flex-col gap-8">
        <header>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
            Money <span className="text-brand-accent">View</span>
          </h1>
          <p className="text-sm text-brand-neutral mt-1">
            {now.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
          </p>
        </header>

        {loading ? (
          <p className="text-brand-neutral">Loading transactions...</p>
        ) : txns.length === 0 ? (
          <p className="text-brand-neutral">No transactions yet. Connect a bank account to get started.</p>
        ) : (
          <>
            {(accounts.length > 0 || properties.length > 0) && (
              <Card>
                <p className="text-sm text-brand-neutral mb-1">Net worth</p>
                <p className={`text-3xl font-mono font-semibold mb-6 ${netWorth >= 0 ? 'text-brand-accent' : 'text-brand-loss'}`}>
                  {currency(netWorth)}
                </p>
                {accountsByInstitution.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {accountsByInstitution.map(([institution, insts]) => (
                      <div key={institution} className="bg-brand-surface-raised rounded-xl p-4 border border-brand-border-soft">
                        <p className="text-xs text-brand-neutral mb-3">{institution}</p>
                        <div className="flex flex-col gap-2">
                          {insts.map((a) => {
                            const isLiability = LIABILITY_TYPES.has(a.type);
                            const balance = a.current_balance ?? 0;
                            return (
                              <div key={a.account_id} className="flex items-center justify-between text-sm">
                                <span className="text-brand-text">{a.name}</span>
                                <span className={`font-mono ${isLiability ? 'text-brand-loss' : 'text-brand-text'}`}>
                                  {isLiability ? '-' : ''}{currency(Math.abs(balance))}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <RealEstateSection properties={properties} onChange={setProperties} />
              </Card>
            )}

            {topHoldings.length > 0 && (
              <Card>
                <div className="flex items-center justify-between mb-1">
                  <p className="text-sm text-brand-neutral">Investments</p>
                  <button
                    onClick={() => router.push('/investments')}
                    className="text-xs text-brand-teal-bright hover:text-brand-accent transition-colors"
                  >
                    View portfolio →
                  </button>
                </div>
                <p className="text-3xl font-mono font-semibold mb-1">{currency(investmentTotals.portfolioValue)}</p>
                <p className={`text-sm font-mono mb-6 ${investmentTotals.gain >= 0 ? 'text-brand-accent' : 'text-brand-loss'}`}>
                  {investmentTotals.gain >= 0 ? '+' : ''}
                  {currency(investmentTotals.gain)} ({investmentTotals.gainPct >= 0 ? '+' : ''}
                  {investmentTotals.gainPct.toFixed(1)}%) unrealized
                </p>
                <div className="flex flex-col gap-2">
                  {topHoldings.map((h) => (
                    <div key={h.id} className="flex items-center justify-between text-sm">
                      <span className="text-brand-text">{h.label}</span>
                      <div className="flex items-center gap-3">
                        {h.gain != null && (
                          <span className={`font-mono text-xs ${h.gain >= 0 ? 'text-brand-accent' : 'text-brand-loss'}`}>
                            {h.gain >= 0 ? '+' : ''}
                            {h.gainPct!.toFixed(1)}%
                          </span>
                        )}
                        <span className="font-mono text-brand-text">{currency(h.value)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <SummaryCard label="Income" value={income} tone="accent" />
              <SummaryCard label="Expenses" value={expenses} tone="loss" />
              <SummaryCard label="Net" value={net} tone={net >= 0 ? 'accent' : 'loss'} />
            </section>

            {categoryData.length > 0 && (
              <Card>
                <h2 className="text-lg font-semibold mb-4 text-brand-text">Spending by category</h2>
                <ResponsiveContainer width="100%" height={Math.max(200, categoryData.length * 36)}>
                  <BarChart data={categoryData} layout="vertical" margin={{ left: 24 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={theme.border} horizontal={false} />
                    <XAxis type="number" tickFormatter={(v) => `$${v}`} stroke={theme.neutral} fontSize={12} />
                    <YAxis type="category" dataKey="name" width={140} stroke={theme.neutral} fontSize={12} />
                    <Tooltip
                      formatter={(v: any) => currency(Number(v) || 0)}
                      contentStyle={{ background: theme.surfaceRaised, border: `1px solid ${theme.accent}33`, borderRadius: 8, color: theme.text }}
                      labelStyle={{ color: theme.text }}
                      cursor={{ fill: theme.borderSoft }}
                    />
                    <Bar dataKey="value" fill={theme.loss} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
            )}

            {members.length > 1 && byPerson.length > 0 && (
              <Card>
                <h2 className="text-lg font-semibold mb-4 text-brand-text">Spending by person</h2>
                <div className="flex flex-col gap-2">
                  {byPerson.map((p) => (
                    <div key={p.name} className="flex items-center justify-between py-2 border-b border-brand-border-soft last:border-0">
                      <span className="text-sm text-brand-text">{p.name}</span>
                      <span className="font-mono text-sm text-brand-loss">{currency(p.value)}</span>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {sankeyData && (
              <Card>
                <h2 className="text-lg font-semibold mb-4 text-brand-text">Cash flow</h2>
                <ResponsiveContainer width="100%" height={380}>
                  <Sankey
                    data={sankeyData}
                    nodePadding={24}
                    margin={{ top: 10, bottom: 10, left: 10, right: 120 }}
                    link={{ stroke: theme.accent, strokeOpacity: 0.25 }}
                    node={<SankeyNode />}
                  >
                    <Tooltip
                      formatter={(v: any) => currency(Number(v) || 0)}
                      contentStyle={{ background: theme.surfaceRaised, border: `1px solid ${theme.accent}33`, borderRadius: 8, color: theme.text }}
                      labelStyle={{ color: theme.text }}
                    />
                  </Sankey>
                </ResponsiveContainer>
              </Card>
            )}

            <Card>
              <div className="flex flex-col sm:flex-row gap-3 mb-4">
                <Input
                  type="text"
                  placeholder="Search description or merchant..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="flex-1"
                />
                <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                  <option value="all">All categories</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-brand-neutral border-b border-brand-border">
                      <th className="pb-2 pr-4 font-medium">Date</th>
                      <th className="pb-2 pr-4 font-medium">Description</th>
                      <th className="pb-2 pr-4 font-medium">Category</th>
                      <th className="pb-2 pr-4 font-medium">Account</th>
                      <th className="pb-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTxns.slice(0, 100).map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => setEditingTxn(t)}
                        className="border-b border-brand-border-soft hover:bg-brand-surface-raised transition-colors cursor-pointer"
                      >
                        <td className="py-2 pr-4 text-brand-neutral whitespace-nowrap">
                          {new Date(t.txn_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </td>
                        <td className="py-2 pr-4">{t.merchant || t.description}</td>
                        <td className="py-2 pr-4 text-brand-neutral">{t.category ? titleCase(t.category) : 'Uncategorized'}</td>
                        <td className="py-2 pr-4 text-brand-neutral text-xs">{t.account}</td>
                        <td className={`py-2 text-right font-mono whitespace-nowrap ${t.amount < 0 ? 'text-brand-accent' : 'text-brand-text'}`}>
                          {t.amount < 0 ? '+' : '-'}{currency(Math.abs(t.amount))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredTxns.length > 100 && (
                  <p className="text-xs text-brand-neutral mt-3">
                    Showing 100 of {filteredTxns.length} matching transactions. Narrow your search to see more.
                  </p>
                )}
                {filteredTxns.length === 0 && <EmptyState>No transactions match your filters.</EmptyState>}
              </div>
            </Card>
          </>
        )}
      </div>

      <TransactionEditModal txn={editingTxn} onClose={() => setEditingTxn(null)} onSaved={handleTxnSaved} />
    </main>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone: 'accent' | 'loss' }) {
  return (
    <Card>
      <p className="text-sm text-brand-neutral mb-1">{label}</p>
      <p className={`text-2xl font-mono font-semibold ${tone === 'accent' ? 'text-brand-accent' : 'text-brand-loss'}`}>
        {currency(value)}
      </p>
    </Card>
  );
}

function SankeyNode(props: any) {
  const { x, y, width, height, payload } = props;
  return (
    <Layer>
      <Rectangle x={x} y={y} width={width} height={height} fill={theme.accent} fillOpacity={0.8} />
      <text x={x + width + 8} y={y + height / 2} textAnchor="start" dominantBaseline="middle" fill={theme.text} fontSize={12}>
        {payload.name}
      </text>
    </Layer>
  );
}
