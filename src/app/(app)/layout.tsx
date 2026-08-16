// src/app/(app)/layout.tsx
import React from 'react';
import AppShell from '@/components/AppShell';

export default function AppGroupLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
