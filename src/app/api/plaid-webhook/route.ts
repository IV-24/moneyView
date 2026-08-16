// src/app/api/plaid-webhook/route.ts
//
// Plaid calls this directly when a Hosted Link session finishes.
// There is no logged-in browser context, so this route uses the
// Supabase service-role key.
//
// IMPORTANT:
// The body is intentionally handled as raw text first. That gives us
// a safe foundation for adding Plaid webhook signature verification
// without changing the database processing logic later.

import { NextResponse } from 'next/server';
import { plaidClient } from '@/lib/plaid';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || '';

const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export async function POST(request: Request) {
  try {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error(
        '[plaid-webhook] Missing Supabase service configuration'
      );

      return NextResponse.json(
        { error: 'Server configuration error' },
        { status: 500 }
      );
    }

    // Read the raw body first.
    // Plaid webhook verification depends on the exact request body.
    const rawBody = await request.text();

    let body: any;

    try {
      body = JSON.parse(rawBody);
    } catch {
      console.error(
        '[plaid-webhook] Invalid JSON payload'
      );

      return NextResponse.json(
        { error: 'Invalid JSON' },
        { status: 400 }
      );
    }

    console.log(
      '[plaid-webhook] Received webhook:',
      {
        webhook_type: body.webhook_type,
        webhook_code: body.webhook_code,
        status: body.status,
        link_token_present: Boolean(body.link_token),
        public_token_count: Array.isArray(body.public_tokens)
          ? body.public_tokens.length
          : 0,
      }
    );

    // Only process LINK / SESSION_FINISHED.
    if (
      body.webhook_type !== 'LINK' ||
      body.webhook_code !== 'SESSION_FINISHED'
    ) {
      return NextResponse.json({
        received: true,
        skipped: true,
      });
    }

    // Plaid sends SUCCESS in its current SESSION_FINISHED payload.
    if (
      body.status?.toLowerCase() !== 'success' ||
      !Array.isArray(body.public_tokens) ||
      body.public_tokens.length === 0
    ) {
      console.log(
        '[plaid-webhook] Session did not succeed:',
        body.status
      );

      return NextResponse.json({
        received: true,
      });
    }

    if (!body.link_token) {
      console.error(
        '[plaid-webhook] Missing link_token'
      );

      return NextResponse.json(
        { error: 'Missing link_token' },
        { status: 400 }
      );
    }

    const supabase = createClient(
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      {
        db: {
          schema: 'money_view',
        },
      }
    );

    // Find the application user associated with this Link session.
    const {
      data: session,
      error: sessionError,
    } = await supabase
      .from('plaid_link_sessions')
      .select('user_id, status')
      .eq('link_token', body.link_token)
      .maybeSingle();

    if (sessionError) {
      console.error(
        '[plaid-webhook] Session lookup failed:',
        sessionError
      );

      return NextResponse.json(
        { error: 'Session lookup failed' },
        { status: 500 }
      );
    }

    if (!session) {
      console.error(
        '[plaid-webhook] Unknown link_token'
      );

      return NextResponse.json(
        { error: 'Unknown link_token' },
        { status: 400 }
      );
    }

    // Idempotency protection.
    if (session.status === 'completed') {
      console.log(
        '[plaid-webhook] Session already completed'
      );

      return NextResponse.json({
        received: true,
        alreadyCompleted: true,
      });
    }

    for (const publicToken of body.public_tokens) {
      if (!publicToken) {
        continue;
      }

      try {
        const exchangeResponse =
          await plaidClient.itemPublicTokenExchange({
            public_token: publicToken,
          });

        const accessToken =
          exchangeResponse.data.access_token;

        const itemId =
          exchangeResponse.data.item_id;

        const {
          error: insertError,
        } = await supabase
          .from('plaid_items')
          .upsert(
            {
              user_id: session.user_id,
              item_id: itemId,
              access_token: accessToken,
            },
            {
              onConflict: 'item_id',
            }
          );

        if (insertError) {
          console.error(
            '[plaid-webhook] Failed to save Item:',
            insertError
          );

          return NextResponse.json(
            {
              error:
                'Failed to save Plaid Item',
            },
            { status: 500 }
          );
        }

        console.log(
          '[plaid-webhook] Successfully linked Item:',
          itemId
        );

      } catch (exchangeError: any) {
        console.error(
          '[plaid-webhook] Public token exchange failed:',
          exchangeError?.response?.data ||
            exchangeError
        );

        throw exchangeError;
      }
    }

    const {
      error: sessionUpdateError,
    } = await supabase
      .from('plaid_link_sessions')
      .update({
        status: 'completed',
      })
      .eq('link_token', body.link_token);

    if (sessionUpdateError) {
      console.error(
        '[plaid-webhook] Failed to mark session complete:',
        sessionUpdateError
      );

      return NextResponse.json(
        {
          error:
            'Items linked, but session status update failed',
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      received: true,
      completed: true,
    });

  } catch (error: any) {
    console.error(
      '[plaid-webhook] Unhandled error:',
      error?.response?.data || error
    );

    return NextResponse.json(
      {
        error:
          error?.response?.data?.error_message ||
          'Webhook processing failed',
      },
      { status: 500 }
    );
  }
}