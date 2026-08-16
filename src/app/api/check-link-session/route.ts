// src/app/api/check-link-session/route.ts
//
// Fallback for when Plaid's SESSION_FINISHED webhook doesn't arrive.
// Actively calls /link/token/get to check the session's actual result,
// and if it succeeded, completes the same exchange the webhook would have.

import { NextResponse } from 'next/server';
import { plaidClient } from '@/lib/plaid';
import { createClient } from '@supabase/supabase-js';

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      db: { schema: 'money_view' }
    });

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Find this user's most recent pending session
    const { data: pendingSession, error: sessionFetchError } = await supabase
      .from('plaid_link_sessions')
      .select('link_token')
      .eq('user_id', user.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (sessionFetchError || !pendingSession) {
      return NextResponse.json({ status: 'no_pending_session' });
    }

    // Ask Plaid directly what happened with this session
    const linkTokenGetResponse = await plaidClient.linkTokenGet({
      link_token: pendingSession.link_token,
    });

    console.log('[check-link-session] Raw response:', JSON.stringify(linkTokenGetResponse.data));

    const sessions = linkTokenGetResponse.data.link_sessions || [];
    if (sessions.length === 0) {
      console.log('[check-link-session] No link_sessions found yet');
      return NextResponse.json({ status: 'still_pending' });
    }

    const latestSession = sessions[sessions.length - 1];
    const itemResults = latestSession.results?.item_add_results || [];

    console.log('[check-link-session] itemResults:', JSON.stringify(itemResults));

    if (itemResults.length === 0) {
      return NextResponse.json({ status: 'still_pending' });
    }

    // The SESSION_FINISHED webhook may complete this same session between our
    // "pending" read above and now — re-check right before exchanging so we
    // don't race it into exchanging an already-exchanged public_token.
    const { data: recheckSession } = await supabase
      .from('plaid_link_sessions')
      .select('status')
      .eq('link_token', pendingSession.link_token)
      .maybeSingle();

    if (recheckSession?.status === 'completed') {
      return NextResponse.json({ status: 'completed', itemsLinked: 0 });
    }

    // Complete the exchange for each linked item — same logic the webhook would run
    for (const item of itemResults) {
      const publicToken = item.public_token;
      if (!publicToken) continue;

      let accessToken: string;
      let itemId: string;
      try {
        const exchangeResponse = await plaidClient.itemPublicTokenExchange({
          public_token: publicToken,
        });
        accessToken = exchangeResponse.data.access_token;
        itemId = exchangeResponse.data.item_id;
      } catch (exchangeError) {
        // Most likely the webhook won the race and already exchanged this
        // public_token. If the session is now completed, that's fine —
        // report success instead of surfacing a spurious error.
        const { data: raceCheck } = await supabase
          .from('plaid_link_sessions')
          .select('status')
          .eq('link_token', pendingSession.link_token)
          .maybeSingle();
        if (raceCheck?.status === 'completed') {
          return NextResponse.json({ status: 'completed', itemsLinked: 0 });
        }
        throw exchangeError;
      }

      const { error: insertError } = await supabase
        .from('plaid_items')
        .upsert(
          {
            user_id: user.id,
            item_id: itemId,
            access_token: accessToken,
          },
          { onConflict: 'item_id' },
        );

      if (insertError) {
        console.error('[check-link-session] insert failed:', insertError);
        return NextResponse.json({ error: insertError.message }, { status: 500 });
      }
    }

    await supabase
      .from('plaid_link_sessions')
      .update({ status: 'completed' })
      .eq('link_token', pendingSession.link_token);

    return NextResponse.json({ status: 'completed', itemsLinked: itemResults.length });
  } catch (error: any) {
    console.error('[check-link-session] error:', error?.response?.data || error);
    return NextResponse.json({ error: error?.response?.data?.error_message || String(error) }, { status: 500 });
  }
}