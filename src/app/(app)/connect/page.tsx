// src/app/(app)/connect/page.tsx
'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Button, Card, PageHeader } from '@/components/ui';

export default function Connect() {
  const router = useRouter();
  const [connecting, setConnecting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email || null);
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setCheckingStatus(true);
    setStatusMessage('Checking connection status...');

    let attempts = 0;
    const maxAttempts = 10;

    const interval = setInterval(async () => {
      attempts++;
      const { data: { session: freshSession } } = await supabase.auth.getSession();
      const response = await fetch('/api/check-link-session', {
        method: 'POST',
        headers: { Authorization: `Bearer ${freshSession?.access_token}` },
      });
      const result = await response.json();

      if (result.status === 'completed') {
        clearInterval(interval);
        setCheckingStatus(false);
        setStatusMessage('Bank account successfully connected!');
        return;
      }

      if (result.status === 'no_pending_session') {
        clearInterval(interval);
        setCheckingStatus(false);
        setStatusMessage(null);
        return;
      }

      if (attempts >= maxAttempts) {
        clearInterval(interval);
        setCheckingStatus(false);
        setStatusMessage(null);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, []);

  const handleConnectBank = async () => {
    setConnecting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch('/api/create-link-token', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      const data = await response.json();

      if (!response.ok || !data.hosted_link_url) {
        alert(`Failed to start bank connection: ${data.error || 'Unknown error'}`);
        setConnecting(false);
        return;
      }

      window.location.href = data.hosted_link_url;
    } catch (err) {
      alert(`Error starting bank connection: ${err}`);
      setConnecting(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push('/');
  };

  return (
    <main className="min-h-screen bg-brand-base text-brand-text p-6 md:p-10 pb-28">
      <div className="max-w-2xl mx-auto flex flex-col gap-6">
        <PageHeader
          title="Connect"
          subtitle={email ? `Signed in as ${email}` : 'Manage your bank connections.'}
        />

        <Card className="p-8 flex flex-col items-center text-center gap-4">
          {statusMessage && (
            <p className={`text-sm ${statusMessage.includes('successfully') ? 'text-brand-accent' : 'text-brand-neutral'}`}>
              {checkingStatus && '⏳ '}{statusMessage}
            </p>
          )}
          <Button onClick={handleConnectBank} disabled={connecting} className="w-full max-w-sm">
            {connecting ? 'Redirecting...' : 'Connect Bank Account'}
          </Button>
          <p className="text-xs text-brand-neutral max-w-sm">
            Connect additional banks, credit cards, or investment accounts to bring more data into Money View.
          </p>
        </Card>

        <button onClick={handleSignOut} className="text-sm text-brand-neutral hover:text-brand-text underline self-center transition-colors">
          Sign out
        </button>
      </div>
    </main>
  );
}
