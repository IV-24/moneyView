// src/components/ui.tsx
//
// Small shared primitives so every page pulls the same card/button/input/pill
// styling from one place instead of re-typing the same Tailwind string per
// page. Keep these thin — they're just the theme's building blocks, not a
// full component library.
'use client';

import React from 'react';

export function Card({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return (
    <section className={`bg-brand-surface rounded-2xl p-6 border border-brand-border-soft ${className}`}>
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle }: { title: React.ReactNode; subtitle?: React.ReactNode }) {
  return (
    <header>
      <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-brand-text">{title}</h1>
      {subtitle && <p className="text-sm text-brand-neutral mt-1">{subtitle}</p>}
    </header>
  );
}

const inputBase =
  'p-2.5 rounded-lg bg-brand-base border border-brand-border focus:border-brand-accent focus:outline-none text-sm text-brand-text placeholder:text-brand-faint transition-colors';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className = '', ...rest } = props;
  return <input {...rest} className={`${inputBase} ${className}`} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { className = '', ...rest } = props;
  return <select {...rest} className={`${inputBase} ${className}`} />;
}

export function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
        active
          ? 'bg-brand-accent text-brand-accent-ink border-brand-accent'
          : 'border-brand-border text-brand-neutral hover:text-brand-text hover:border-brand-teal-bright/50'
      }`}
    >
      {children}
    </button>
  );
}

export function Button({
  variant = 'primary',
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' }) {
  const base = 'py-3 px-4 rounded-xl font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed';
  const variantClass =
    variant === 'primary'
      ? 'bg-brand-accent text-brand-accent-ink hover:bg-brand-accent-dim'
      : 'border border-brand-accent text-brand-accent hover:bg-brand-accent/10';
  return <button {...rest} className={`${base} ${variantClass} ${className}`} />;
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="text-brand-neutral py-6 text-center">{children}</p>;
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60"
      onClick={onClose}
    >
      <div
        className="bg-brand-surface-raised border border-brand-border rounded-2xl p-6 w-full max-w-md shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {title && <h3 className="text-lg font-semibold text-brand-text mb-4">{title}</h3>}
        {children}
      </div>
    </div>
  );
}
