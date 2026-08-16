// src/app/api/exchange-public-token/route.ts

import { NextResponse } from 'next/server';
import { plaidClient } from '@/lib/plaid';
import { createClient } from '@supabase/supabase-js';

export async function POST(request: Request) {
  try {
    const authHeader =
      request.headers.get('Authorization');

    if (!authHeader) {
      console.error(
        '[exchange-public-token] Missing Authorization header'
      );

      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL || '';

    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json(
        { error: 'Server configuration error' },
        { status: 500 }
      );
    }

    const supabase = createClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        global: {
          headers: {
            Authorization: authHeader,
          },
        },
        db: {
          schema: 'money_view',
        },
      }
    );

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      console.error(
        '[exchange-public-token] User verification failed:',
        userError
      );

      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const requestBody = await request.json();

    const publicToken =
      requestBody?.public_token;

    if (
      typeof publicToken !== 'string' ||
      !publicToken.trim()
    ) {
      return NextResponse.json(
        { error: 'Missing public_token' },
        { status: 400 }
      );
    }

    const response =
      await plaidClient.itemPublicTokenExchange({
        public_token: publicToken,
      });

    const accessToken =
      response.data.access_token;

    const itemId =
      response.data.item_id;

    if (!accessToken || !itemId) {
      console.error(
        '[exchange-public-token] Plaid returned incomplete exchange response'
      );

      return NextResponse.json(
        { error: 'Incomplete Plaid exchange response' },
        { status: 500 }
      );
    }

    const {
      data: insertedRow,
      error: insertError,
    } = await supabase
      .from('plaid_items')
      .upsert(
        {
          user_id: user.id,
          item_id: itemId,
          access_token: accessToken,
        },
        {
          onConflict: 'item_id',
        }
      )
      .select();

    if (insertError) {
      console.error(
        '[exchange-public-token] Database error:',
        insertError
      );

      return NextResponse.json(
        {
          error:
            insertError.message ||
            'Failed to save Plaid Item',
        },
        { status: 500 }
      );
    }

    if (!insertedRow || insertedRow.length === 0) {
      return NextResponse.json(
        {
          error:
            'No database row returned after Plaid Item insert',
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      itemId,
    });

  } catch (error: any) {
    console.error(
      '[exchange-public-token] Unhandled error:',
      error?.response?.data || error
    );

    return NextResponse.json(
      {
        error:
          error?.response?.data?.error_message ||
          'Failed to exchange Plaid token',
      },
      { status: 500 }
    );
  }
}