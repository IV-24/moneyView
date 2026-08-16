// src/app/api/disconnect-plaid-item/route.ts
//
// Permanently removes a Plaid Item from the current user's account.
//
// Flow:
// 1. Authenticate the user.
// 2. Find the user's Plaid Item.
// 3. Tell Plaid to remove the Item.
// 4. Delete the Item from our database.
// 5. Delete its sync cursor.
//
// IMPORTANT:
// We only delete the database record AFTER Plaid confirms removal.

import { NextResponse } from 'next/server';
import { plaidClient } from '@/lib/plaid';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || '';

const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export async function POST(request: Request) {
  try {
    const authHeader =
      request.headers.get('Authorization');

    if (!authHeader) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      return NextResponse.json(
        { error: 'Server configuration error' },
        { status: 500 }
      );
    }

    const supabase = createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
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
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const body = await request.json();

    const itemId =
      typeof body?.item_id === 'string'
        ? body.item_id.trim()
        : '';

    if (!itemId) {
      return NextResponse.json(
        { error: 'Missing item_id' },
        { status: 400 }
      );
    }

    // Find the Item belonging to this authenticated user.
    const {
      data: item,
      error: itemFetchError,
    } = await supabase
      .from('plaid_items')
      .select(
        'item_id, access_token, user_id'
      )
      .eq('item_id', itemId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (itemFetchError) {
      console.error(
        '[disconnect-plaid-item] Item lookup failed:',
        itemFetchError
      );

      return NextResponse.json(
        { error: 'Failed to find Plaid Item' },
        { status: 500 }
      );
    }

    if (!item) {
      return NextResponse.json(
        { error: 'Plaid Item not found' },
        { status: 404 }
      );
    }

    // This is the actual Plaid revocation.
    await plaidClient.itemRemove({
      access_token: item.access_token,
    });

    // Remove the local sync cursor.
    const {
      error: cursorDeleteError,
    } = await supabase
      .from('plaid_sync_cursors')
      .delete()
      .eq('item_id', itemId);

    if (cursorDeleteError) {
      console.error(
        '[disconnect-plaid-item] Failed to delete sync cursor:',
        cursorDeleteError
      );

      return NextResponse.json(
        {
          error:
            'Plaid Item was removed, but the local sync cursor could not be deleted.',
        },
        { status: 500 }
      );
    }

    // Remove the local Item record.
    const {
      error: itemDeleteError,
    } = await supabase
      .from('plaid_items')
      .delete()
      .eq('item_id', itemId)
      .eq('user_id', user.id);

    if (itemDeleteError) {
      console.error(
        '[disconnect-plaid-item] Failed to delete local Item:',
        itemDeleteError
      );

      return NextResponse.json(
        {
          error:
            'Plaid Item was removed, but the local Item record could not be deleted.',
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      itemId,
      message: 'Plaid Item disconnected successfully.',
    });

  } catch (error: any) {
    console.error(
      '[disconnect-plaid-item] Error:',
      error?.response?.data || error
    );

    return NextResponse.json(
      {
        error:
          error?.response?.data?.error_message ||
          'Failed to disconnect Plaid Item',
      },
      { status: 500 }
    );
  }
}