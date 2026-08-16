// src/components/RealEstateSection.tsx
//
// Manual property tracking, rendered inside Dashboard's Net Worth card.
// Dashboard owns the `properties` array (fetched alongside accounts/txns)
// and folds current_value/mortgage_balance into its net worth total; this
// component is just the list + add/edit form + writes.
'use client';

import React, { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { currency } from '@/lib/format';
import { Button, Input, Select } from './ui';

export type Property = {
  id: string;
  address: string;
  property_type: string;
  purchase_price: number | null;
  purchase_date: string | null;
  current_value: number;
  value_source: string;
  value_updated_at: string;
  mortgage_balance: number | null;
  notes: string | null;
};

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  primary_residence: 'Primary Residence',
  rental: 'Rental',
  land: 'Land',
  other: 'Other',
};

type FormState = {
  address: string;
  property_type: string;
  purchase_price: string;
  purchase_date: string;
  current_value: string;
  mortgage_balance: string;
};

const emptyForm: FormState = {
  address: '',
  property_type: 'primary_residence',
  purchase_price: '',
  purchase_date: '',
  current_value: '',
  mortgage_balance: '',
};

export function RealEstateSection({
  properties,
  onChange,
}: {
  properties: Property[];
  onChange: (properties: Property[]) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formValueSource, setFormValueSource] = useState<'manual' | 'rentcast'>('manual');
  const [saving, setSaving] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const startAdd = () => {
    setForm(emptyForm);
    setFormValueSource('manual');
    setEstimateError(null);
    setEditingId(null);
    setAdding(true);
  };

  const startEdit = (p: Property) => {
    setForm({
      address: p.address,
      property_type: p.property_type,
      purchase_price: p.purchase_price?.toString() || '',
      purchase_date: p.purchase_date || '',
      current_value: p.current_value.toString(),
      mortgage_balance: p.mortgage_balance?.toString() || '',
    });
    setFormValueSource(p.value_source === 'rentcast' ? 'rentcast' : 'manual');
    setEstimateError(null);
    setEditingId(p.id);
    setAdding(true);
  };

  const cancel = () => {
    setAdding(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const handleEstimate = async () => {
    if (!form.address) return;
    setEstimating(true);
    setEstimateError(null);
    try {
      const response = await fetch('/api/property-value', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: form.address }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.value !== 'number') {
        setEstimateError(result.error || 'Failed to fetch value');
        return;
      }
      setForm((f) => ({ ...f, current_value: result.value.toString() }));
      setFormValueSource('rentcast');
    } catch (err) {
      setEstimateError(String(err));
    } finally {
      setEstimating(false);
    }
  };

  const handleSave = async () => {
    if (!form.address || !form.current_value) return;
    setSaving(true);
    const payload = {
      address: form.address,
      property_type: form.property_type,
      purchase_price: form.purchase_price ? parseFloat(form.purchase_price) : null,
      purchase_date: form.purchase_date || null,
      current_value: parseFloat(form.current_value),
      mortgage_balance: form.mortgage_balance ? parseFloat(form.mortgage_balance) : null,
    };

    if (editingId) {
      const { data, error } = await supabase
        .from('properties')
        .update({ ...payload, value_source: formValueSource, value_updated_at: new Date().toISOString() })
        .eq('id', editingId)
        .select()
        .single();
      setSaving(false);
      if (!error && data) {
        onChange(properties.map((p) => (p.id === editingId ? (data as Property) : p)));
        cancel();
      }
    } else {
      const { data, error } = await supabase
        .from('properties')
        .insert({ ...payload, value_source: formValueSource })
        .select()
        .single();
      setSaving(false);
      if (!error && data) {
        onChange([...properties, data as Property]);
        cancel();
      }
    }
  };

  const handleDelete = async (id: string) => {
    await supabase.from('properties').delete().eq('id', id);
    onChange(properties.filter((p) => p.id !== id));
  };

  const handleRefresh = async (p: Property, e: React.MouseEvent) => {
    e.stopPropagation();
    setRefreshingId(p.id);
    setRefreshError(null);
    try {
      const response = await fetch('/api/property-value', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: p.address }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.value !== 'number') {
        setRefreshError(result.error || 'Failed to fetch value');
        return;
      }
      const value_updated_at = new Date().toISOString();
      const { data, error } = await supabase
        .from('properties')
        .update({ current_value: result.value, value_source: 'rentcast', value_updated_at })
        .eq('id', p.id)
        .select()
        .single();
      if (!error && data) {
        onChange(properties.map((prop) => (prop.id === p.id ? (data as Property) : prop)));
      } else if (error) {
        setRefreshError(error.message);
      }
    } catch (err) {
      setRefreshError(String(err));
    } finally {
      setRefreshingId(null);
    }
  };

  return (
    <div className="mt-6 pt-6 border-t border-brand-border-soft">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-brand-text">Real estate</h3>
        {!adding && (
          <Button variant="secondary" onClick={startAdd} className="!py-1.5 !px-3 text-xs">
            + Add property
          </Button>
        )}
      </div>

      {refreshError && <p className="text-xs text-brand-loss mb-2">{refreshError}</p>}

      {properties.length > 0 && (
        <div className="flex flex-col gap-2 mb-3">
          {properties.map((p) => {
            const equity = p.current_value - (p.mortgage_balance || 0);
            const refreshing = refreshingId === p.id;
            return (
              <div
                key={p.id}
                onClick={() => startEdit(p)}
                className="bg-brand-surface-raised rounded-xl p-4 border border-brand-border-soft cursor-pointer hover:border-brand-teal-bright/40 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-brand-text">{p.address}</p>
                    <p className="text-xs text-brand-neutral">
                      {PROPERTY_TYPE_LABELS[p.property_type] || p.property_type}
                      {p.mortgage_balance ? ` · ${currency(p.mortgage_balance)} mortgage` : ''}
                      {' · '}
                      {p.value_source === 'rentcast' ? 'RentCast estimate' : 'Manual value'} ·{' '}
                      {new Date(p.value_updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={(e) => handleRefresh(p, e)}
                      disabled={refreshing}
                      className="text-xs text-brand-teal-bright hover:text-brand-accent transition-colors disabled:opacity-50"
                    >
                      {refreshing ? 'Refreshing...' : 'Refresh'}
                    </button>
                    <span className="font-mono text-sm text-brand-text">{currency(equity)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {adding && (
        <div className="bg-brand-surface-raised rounded-xl p-4 border border-brand-border flex flex-col gap-3">
          <Input
            placeholder="Address"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              value={form.property_type}
              onChange={(e) => setForm({ ...form, property_type: e.target.value })}
            >
              {Object.entries(PROPERTY_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            <Input
              type="date"
              placeholder="Purchase date"
              value={form.purchase_date}
              onChange={(e) => setForm({ ...form, purchase_date: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              type="number"
              placeholder="Purchase price $"
              value={form.purchase_price}
              onChange={(e) => setForm({ ...form, purchase_price: e.target.value })}
            />
            <Input
              type="number"
              placeholder="Current value $"
              value={form.current_value}
              onChange={(e) => {
                setForm({ ...form, current_value: e.target.value });
                setFormValueSource('manual');
              }}
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleEstimate}
              disabled={estimating || !form.address}
              className="text-xs text-brand-teal-bright hover:text-brand-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {estimating ? 'Estimating...' : 'Estimate value with RentCast'}
            </button>
            {formValueSource === 'rentcast' && form.current_value && (
              <span className="text-xs text-brand-neutral">Filled from RentCast — edit to override</span>
            )}
          </div>
          {estimateError && <p className="text-xs text-brand-loss">{estimateError}</p>}
          <Input
            type="number"
            placeholder="Mortgage balance $ (optional)"
            value={form.mortgage_balance}
            onChange={(e) => setForm({ ...form, mortgage_balance: e.target.value })}
          />
          <div className="flex gap-3">
            <Button
              variant="primary"
              onClick={handleSave}
              disabled={saving || !form.address || !form.current_value}
              className="flex-1"
            >
              {saving ? 'Saving...' : editingId ? 'Save changes' : 'Add property'}
            </Button>
            <Button variant="secondary" onClick={cancel} disabled={saving} className="flex-1">
              Cancel
            </Button>
            {editingId && (
              <button
                onClick={() => handleDelete(editingId)}
                className="text-xs text-brand-neutral hover:text-brand-loss transition-colors px-2"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      )}

      {properties.length === 0 && !adding && (
        <p className="text-xs text-brand-neutral">
          No properties tracked yet — tap "+ Add property" above to include your home or other real estate in your
          net worth.
        </p>
      )}
    </div>
  );
}
