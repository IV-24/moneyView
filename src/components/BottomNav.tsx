// src/components/BottomNav.tsx
'use client';

import React from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { theme } from '@/lib/theme';

const tabs = [
  { key: 'home', label: 'Home', href: '/dashboard', icon: 'M3 12l9-9 9 9M4 10v10h16V10' },
  { key: 'investments', label: 'Invest', href: '/investments', icon: 'M3 17l6-6 4 4 8-8M14 7h7v7' },
  { key: 'explorer', label: 'Explorer', href: '/explorer', icon: 'M4 6h16M4 12h10M4 18h16' },
  { key: 'budgets', label: 'Budgets', href: '/budgets', icon: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 15a3 3 0 100-6 3 3 0 000 6z' },
  { key: 'connect', label: 'Connect', href: '/connect', icon: 'M12 4v16m8-8H4' },
  { key: 'reports', label: 'Reports', href: '/reports', icon: 'M9 17V9m4 8V5m4 12v-6M4 4h16v16H4z' },
];

export default function BottomNav() {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-brand-surface border-t border-brand-border-soft pb-[env(safe-area-inset-bottom)] z-50">
      <div className="max-w-6xl mx-auto flex items-stretch justify-around">
        {tabs.map((t) => {
          const isActive = pathname === t.href;
          const color = isActive ? theme.accent : theme.sage;
          return (
            <button
              key={t.key}
              onClick={() => router.push(t.href)}
              className="relative flex-1 flex flex-col items-center gap-1 py-3 transition-colors"
            >
              {isActive && (
                <span
                  className="absolute top-0 h-0.5 w-8 rounded-full"
                  style={{ background: theme.accent, boxShadow: `0 0 8px 1px ${theme.accent}` }}
                />
              )}
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d={t.icon} />
              </svg>
              <span className="text-[11px] font-medium" style={{ color }}>
                {t.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
