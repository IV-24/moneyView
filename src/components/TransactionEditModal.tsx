// src/components/TransactionEditModal.tsx
//
// Shared row-editor used by both Explorer and Dashboard's transaction
// tables, so there's one write path (and one place to fix bugs) instead of
// two copies. Edits category, exclude flag, household member, and tags.
'use client';

import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button, Input, Modal, Select } from './ui';

export type EditableTxn = {
  id: string;
  description: string;
  merchant: string | null;
  category: string | null;
  is_excluded: boolean | null;
  household_member: string | null;
  tags: string[] | null;
};

type HouseholdMember = { user_id: string; display_name: string };

export function TransactionEditModal({
  txn,
  onClose,
  onSaved,
}: {
  txn: EditableTxn | null;
  onClose: () => void;
  onSaved: (updated: EditableTxn) => void;
}) {
  const [category, setCategory] = useState('');
  const [isExcluded, setIsExcluded] = useState(false);
  const [householdMember, setHouseholdMember] = useState('');
  const [tags, setTags] = useState('');
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!txn) return;
    setCategory(txn.category || '');
    setIsExcluded(!!txn.is_excluded);
    setHouseholdMember(txn.household_member || '');
    setTags((txn.tags || []).join(', '));
    setError(null);
  }, [txn]);

  useEffect(() => {
    supabase
      .from('household_members')
      .select('user_id, display_name')
      .then(({ data }) => {
        if (data) setMembers(data as HouseholdMember[]);
      });
  }, []);

  if (!txn) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    const parsedTags = tags.split(',').map((t) => t.trim()).filter(Boolean);
    const updated: Partial<EditableTxn> = {
      category: category.trim() || null,
      is_excluded: isExcluded,
      household_member: householdMember || null,
      tags: parsedTags.length > 0 ? parsedTags : null,
    };

    const { error: updateError } = await supabase.from('transactions').update(updated).eq('id', txn.id);

    setSaving(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    onSaved({ ...txn, ...updated });
    onClose();
  };

  return (
    <Modal open={!!txn} onClose={onClose} title={txn.merchant || txn.description}>
      <div className="flex flex-col gap-4">
        <div>
          <label className="text-xs text-brand-neutral mb-1 block">Category</label>
          <Input value={category} onChange={(e) => setCategory(e.target.value)} className="w-full" />
        </div>
        <div>
          <label className="text-xs text-brand-neutral mb-1 block">Household member</label>
          <Select value={householdMember} onChange={(e) => setHouseholdMember(e.target.value)} className="w-full">
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.display_name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label className="text-xs text-brand-neutral mb-1 block">Tags (comma-separated)</label>
          <Input value={tags} onChange={(e) => setTags(e.target.value)} className="w-full" />
        </div>
        <label className="flex items-center gap-2 text-sm text-brand-text cursor-pointer">
          <input
            type="checkbox"
            checked={isExcluded}
            onChange={(e) => setIsExcluded(e.target.checked)}
            className="accent-brand-accent"
          />
          Exclude from totals
        </label>
        {error && <p className="text-xs text-brand-loss">{error}</p>}
        <div className="flex gap-3 mt-2">
          <Button variant="primary" onClick={handleSave} disabled={saving} className="flex-1">
            {saving ? 'Saving...' : 'Save'}
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={saving} className="flex-1">
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}
