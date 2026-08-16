// src/context/SourceFilterContext.tsx
'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';

export type HouseholdMemberOption = { id: string; name: string };

type SourceFilterContextType = {
  selectedInstitutions: string[]; // empty array = all sources
  setSelectedInstitutions: (insts: string[]) => void;
  availableInstitutions: string[];
  setAvailableInstitutions: (insts: string[]) => void;

  selectedMembers: string[]; // household_members.user_id values; empty = all members
  setSelectedMembers: (ids: string[]) => void;
  availableMembers: HouseholdMemberOption[];
  setAvailableMembers: (members: HouseholdMemberOption[]) => void;
};

const SourceFilterContext = createContext<SourceFilterContextType | undefined>(undefined);
const STORAGE_KEY = 'money-view-source-filter';
const MEMBER_STORAGE_KEY = 'money-view-member-filter';

export function SourceFilterProvider({ children }: { children: React.ReactNode }) {
  const [selectedInstitutions, setSelectedInstitutionsState] = useState<string[]>([]);
  const [availableInstitutions, setAvailableInstitutions] = useState<string[]>([]);
  const [selectedMembers, setSelectedMembersState] = useState<string[]>([]);
  const [availableMembers, setAvailableMembers] = useState<HouseholdMemberOption[]>([]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) setSelectedInstitutionsState(JSON.parse(stored));
    } catch {
      // ignore malformed/missing storage
    }
    try {
      const storedMembers = window.localStorage.getItem(MEMBER_STORAGE_KEY);
      if (storedMembers) setSelectedMembersState(JSON.parse(storedMembers));
    } catch {
      // ignore malformed/missing storage
    }
  }, []);

  const setSelectedInstitutions = (insts: string[]) => {
    setSelectedInstitutionsState(insts);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(insts));
    } catch {
      // ignore storage failures
    }
  };

  const setSelectedMembers = (ids: string[]) => {
    setSelectedMembersState(ids);
    try {
      window.localStorage.setItem(MEMBER_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // ignore storage failures
    }
  };

  return (
    <SourceFilterContext.Provider
      value={{
        selectedInstitutions,
        setSelectedInstitutions,
        availableInstitutions,
        setAvailableInstitutions,
        selectedMembers,
        setSelectedMembers,
        availableMembers,
        setAvailableMembers,
      }}
    >
      {children}
    </SourceFilterContext.Provider>
  );
}

export function useSourceFilter() {
  const ctx = useContext(SourceFilterContext);
  if (!ctx) throw new Error('useSourceFilter must be used within SourceFilterProvider');
  return ctx;
}
