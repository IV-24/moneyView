// src/app/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Button, Input } from '@/components/ui';

export default function Home() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (session) {
          router.replace('/dashboard');
        } else {
          setChecking(false);
        }
      })
      .catch(() => setChecking(false));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) router.replace('/dashboard');
    });
    return () => subscription.unsubscribe();
  }, [router]);

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) alert(error.message);
    setLoading(false);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) alert(error.message);
    setLoading(false);
  };

  if (checking) return null;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6 bg-brand-base text-brand-text">
      <div className="w-full max-w-md p-8 rounded-2xl bg-brand-surface border border-brand-border shadow-2xl text-center">
        <h1 className="text-3xl font-bold tracking-tight mb-2">
          Money <span className="text-brand-accent">View</span>
        </h1>
        <p className="text-sm text-brand-neutral mb-8">Sign in to access your financial layer.</p>
        <form className="flex flex-col gap-4">
          <Input
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full"
          />
          <Input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full"
          />
          <div className="flex gap-4 mt-2">
            <Button variant="primary" onClick={handleSignIn} disabled={loading} className="flex-1">
              Sign In
            </Button>
            <Button variant="secondary" onClick={handleSignUp} disabled={loading} className="flex-1">
              Sign Up
            </Button>
          </div>
        </form>
      </div>
    </main>
  );
}
