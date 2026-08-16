// src/components/AppShell.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { SourceFilterProvider, useSourceFilter } from '@/context/SourceFilterContext';
import BottomNav from './BottomNav';

type FilterOption = { id: string; label: string };

function FilterDropdown({
  allLabel,
  options,
  selected,
  onChange,
}: {
  allLabel: string;
  options: FilterOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  if (options.length <= 1) return null;

  const selectedLabels = options.filter((o) => selected.includes(o.id)).map((o) => o.label);
  const label = selected.length === 0 ? allLabel : selectedLabels.join(', ');

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((i) => i !== id) : [...selected, id]);
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="text-xs px-3 py-1.5 rounded-full border border-brand-border text-brand-neutral hover:text-brand-text hover:border-brand-teal-bright/50 transition-colors"
      >
        {label}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 bg-brand-surface-raised border border-brand-border rounded-xl p-2 w-52 z-50 shadow-xl">
          <button
            onClick={() => {
              onChange([]);
              setOpen(false);
            }}
            className={`w-full text-left text-xs px-2 py-1.5 rounded-lg hover:bg-brand-border/40 ${
              selected.length === 0 ? 'text-brand-accent' : 'text-brand-text'
            }`}
          >
            {allLabel}
          </button>
          {options.map((o) => (
            <button
              key={o.id}
              onClick={() => toggle(o.id)}
              className={`w-full text-left text-xs px-2 py-1.5 rounded-lg hover:bg-brand-border/40 flex items-center justify-between ${
                selected.includes(o.id) ? 'text-brand-accent' : 'text-brand-text'
              }`}
            >
              {o.label}
              {selected.includes(o.id) && <span>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SourceFilterBar() {
  const {
    selectedInstitutions,
    setSelectedInstitutions,
    availableInstitutions,
    selectedMembers,
    setSelectedMembers,
    availableMembers,
  } = useSourceFilter();

  if (availableInstitutions.length <= 1 && availableMembers.length <= 1) return null;

  return (
    <div className="sticky top-0 z-40 bg-brand-base/95 backdrop-blur border-b border-brand-border-soft px-6 py-2 flex justify-end gap-2">
      <FilterDropdown
        allLabel="All Members"
        options={availableMembers.map((m) => ({ id: m.id, label: m.name }))}
        selected={selectedMembers}
        onChange={setSelectedMembers}
      />
      <FilterDropdown
        allLabel="All Sources"
        options={availableInstitutions.map((i) => ({ id: i, label: i }))}
        selected={selectedInstitutions}
        onChange={setSelectedInstitutions}
      />
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!session) {
          router.push('/');
          return;
        }
        setChecked(true);
      })
      .catch(() => router.push('/'));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) router.push('/');
    });
    return () => subscription.unsubscribe();
  }, [router]);

  if (!checked) return null;

  return (
    <SourceFilterProvider>
      <SourceFilterBar />
      {children}
      <BottomNav />
    </SourceFilterProvider>
  );
}
