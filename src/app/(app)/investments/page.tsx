// src/app/(app)/investments/page.tsx
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { supabase } from '@/lib/supabase';
import { useSourceFilter } from '@/context/SourceFilterContext';
import { theme } from '@/lib/theme';
import { currency, titleCase } from '@/lib/format';
import { Card, EmptyState, PageHeader } from '@/components/ui';

type InvestmentAccount = {
  account_id: string;
  name: string;
  institution_name: string | null;
  current_balance: number | null;
};

type Holding = {
  account_id: string;
  security_id: string;
  quantity: number;
  institution_price: number | null;
  institution_value: number | null;
  cost_basis: number | null;
  securities: { name: string | null; ticker_symbol: string | null; type: string | null } | null;
};

export default function Investments() {
  const { selectedInstitutions } = useSourceFilter();
  const [accounts, setAccounts] = useState<InvestmentAccount[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [accountsResult, holdingsResult] = await Promise.all([
        supabase.from('accounts').select('account_id, name, institution_name, current_balance').eq('type', 'investment'),
        supabase
          .from('investment_holdings')
          .select('account_id, security_id, quantity, institution_price, institution_value, cost_basis, securities(name, ticker_symbol, type)'),
      ]);
      if (!accountsResult.error && accountsResult.data) setAccounts(accountsResult.data as InvestmentAccount[]);
      if (!holdingsResult.error && holdingsResult.data) setHoldings(holdingsResult.data as unknown as Holding[]);
      setLoading(false);
    })();
  }, []);

  const filteredAccounts = useMemo(() => {
    if (selectedInstitutions.length === 0) return accounts;
    return accounts.filter((a) => a.institution_name && selectedInstitutions.includes(a.institution_name));
  }, [accounts, selectedInstitutions]);

  const accountIds = useMemo(() => new Set(filteredAccounts.map((a) => a.account_id)), [filteredAccounts]);
  const filteredHoldings = useMemo(() => holdings.filter((h) => accountIds.has(h.account_id)), [holdings, accountIds]);

  const rows = useMemo(() => {
    return filteredHoldings
      .map((h) => {
        const value = h.institution_value ?? 0;
        const costBasis = h.cost_basis;
        const gain = costBasis != null ? value - costBasis : null;
        const gainPct = costBasis != null && costBasis > 0 ? (gain! / costBasis) * 100 : null;
        return {
          id: `${h.account_id}-${h.security_id}`,
          name: h.securities?.name || h.security_id,
          ticker: h.securities?.ticker_symbol || null,
          type: h.securities?.type || 'other',
          quantity: h.quantity,
          price: h.institution_price,
          value,
          costBasis,
          gain,
          gainPct,
        };
      })
      .sort((a, b) => b.value - a.value);
  }, [filteredHoldings]);

  const totals = useMemo(() => {
    const portfolioValue = rows.reduce((sum, r) => sum + r.value, 0);
    const withBasis = rows.filter((r) => r.costBasis != null);
    const costBasisTotal = withBasis.reduce((sum, r) => sum + (r.costBasis || 0), 0);
    const valueOfBasisHoldings = withBasis.reduce((sum, r) => sum + r.value, 0);
    const gain = valueOfBasisHoldings - costBasisTotal;
    const gainPct = costBasisTotal > 0 ? (gain / costBasisTotal) * 100 : 0;
    return { portfolioValue, costBasisTotal, gain, gainPct };
  }, [rows]);

  const allocation = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((r) => {
      const label = titleCase(r.type);
      map.set(label, (map.get(label) || 0) + r.value);
    });
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value);
  }, [rows]);

  return (
    <main className="min-h-screen bg-brand-base text-brand-text p-6 md:p-10 pb-28">
      <div className="max-w-6xl mx-auto flex flex-col gap-6">
        <PageHeader title="Investments" subtitle="Holdings, allocation, and performance across your brokerage accounts." />

        {loading ? (
          <p className="text-brand-neutral">Loading holdings...</p>
        ) : rows.length === 0 ? (
          <EmptyState>
            No investment holdings yet. Connect a brokerage account from the Connect tab to see your portfolio here.
          </EmptyState>
        ) : (
          <>
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-brand-surface rounded-xl p-4 border border-brand-border-soft">
                <p className="text-xs text-brand-neutral mb-1">Portfolio value</p>
                <p className="text-lg font-mono font-semibold text-brand-text">{currency(totals.portfolioValue)}</p>
              </div>
              <div className="bg-brand-surface rounded-xl p-4 border border-brand-border-soft">
                <p className="text-xs text-brand-neutral mb-1">Cost basis</p>
                <p className="text-lg font-mono font-semibold text-brand-neutral">{currency(totals.costBasisTotal)}</p>
              </div>
              <div className="bg-brand-surface rounded-xl p-4 border border-brand-border-soft">
                <p className="text-xs text-brand-neutral mb-1">Unrealized gain/loss</p>
                <p className={`text-lg font-mono font-semibold ${totals.gain >= 0 ? 'text-brand-accent' : 'text-brand-loss'}`}>
                  {totals.gain >= 0 ? '+' : ''}
                  {currency(totals.gain)} ({totals.gainPct >= 0 ? '+' : ''}
                  {totals.gainPct.toFixed(1)}%)
                </p>
              </div>
            </section>

            {allocation.length > 1 && (
              <Card>
                <h2 className="text-lg font-semibold mb-4 text-brand-text">Allocation</h2>
                <ResponsiveContainer width="100%" height={Math.max(160, allocation.length * 40)}>
                  <BarChart data={allocation} layout="vertical" margin={{ left: 24 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={theme.border} horizontal={false} />
                    <XAxis type="number" tickFormatter={(v) => `$${v}`} stroke={theme.neutral} fontSize={12} />
                    <YAxis type="category" dataKey="name" width={100} stroke={theme.neutral} fontSize={12} />
                    <Tooltip
                      formatter={(v: any) => currency(Number(v) || 0)}
                      contentStyle={{ background: theme.surfaceRaised, border: `1px solid ${theme.accent}33`, borderRadius: 8, color: theme.text }}
                      labelStyle={{ color: theme.text }}
                      cursor={{ fill: theme.borderSoft }}
                    />
                    <Bar dataKey="value" fill={theme.teal} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
            )}

            <Card>
              <h2 className="text-lg font-semibold mb-4 text-brand-text">Holdings</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-brand-neutral border-b border-brand-border">
                      <th className="pb-2 pr-4 font-medium">Security</th>
                      <th className="pb-2 pr-4 font-medium">Type</th>
                      <th className="pb-2 pr-4 text-right font-medium">Quantity</th>
                      <th className="pb-2 pr-4 text-right font-medium">Price</th>
                      <th className="pb-2 pr-4 text-right font-medium">Value</th>
                      <th className="pb-2 text-right font-medium">Gain/Loss</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-b border-brand-border-soft hover:bg-brand-surface-raised transition-colors">
                        <td className="py-2 pr-4">
                          <span className="text-brand-text">{r.ticker || r.name}</span>
                          {r.ticker && <span className="text-brand-neutral text-xs block">{r.name}</span>}
                        </td>
                        <td className="py-2 pr-4 text-brand-neutral text-xs">{titleCase(r.type)}</td>
                        <td className="py-2 pr-4 text-right font-mono text-brand-neutral">
                          {r.quantity.toLocaleString('en-US', { maximumFractionDigits: 3 })}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-brand-neutral">
                          {r.price != null ? currency(r.price) : '—'}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-brand-text">{currency(r.value)}</td>
                        <td className="py-2 text-right font-mono whitespace-nowrap">
                          {r.gain == null ? (
                            <span className="text-brand-neutral">—</span>
                          ) : (
                            <span className={r.gain >= 0 ? 'text-brand-accent' : 'text-brand-loss'}>
                              {r.gain >= 0 ? '+' : ''}
                              {currency(r.gain)} ({r.gainPct! >= 0 ? '+' : ''}
                              {r.gainPct!.toFixed(1)}%)
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
