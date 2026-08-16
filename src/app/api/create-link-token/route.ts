// src/app/api/create-link-token/route.ts

import { NextResponse } from 'next/server';
import { plaidClient } from '@/lib/plaid';
import { Products, CountryCode } from 'plaid';
import { createClient } from '@supabase/supabase-js';

// This must exactly match the URL configured in Plaid for Hosted Link.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get('Authorization');

    if (!authHeader) {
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
      console.error(
        '[create-link-token] Missing Supabase environment variables'
      );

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
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const response = await plaidClient.linkTokenCreate({
      user: {
        client_user_id: user.id,
      },

      client_name: 'Money View',

      products: [
        Products.Transactions,
      ],

      optional_products: [
        Products.Investments,
        Products.Liabilities,
      ],

      transactions: {
        days_requested: 730,
      },

      country_codes: [
        CountryCode.Us,
      ],

      language: 'en',

      redirect_uri: SITE_URL,

      webhook: `${SITE_URL.replace(/\/+$/, '')}/api/plaid-webhook`,

      hosted_link: {
        completion_redirect_uri: SITE_URL,
      },
    });

    const {
      link_token,
      hosted_link_url,
    } = response.data;

    if (!link_token) {
      console.error(
        '[create-link-token] Plaid did not return link_token'
      );

      return NextResponse.json(
        { error: 'Plaid did not return a link token' },
        { status: 500 }
      );
    }

    if (!hosted_link_url) {
      console.error(
        '[create-link-token] Plaid did not return hosted_link_url'
      );

      return NextResponse.json(
        { error: 'Hosted Link URL not returned by Plaid' },
        { status: 500 }
      );
    }

    const {
      error: insertError,
    } = await supabase
      .from('plaid_link_sessions')
      .insert({
        link_token,
        user_id: user.id,
        status: 'pending',
      });

    if (insertError) {
      console.error(
        '[create-link-token] Failed to record Link session:',
        insertError
      );

      return NextResponse.json(
        {
          error:
            `Failed to record Link session: ${insertError.message}`,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      hosted_link_url,
      link_token,
    });

  } catch (error: any) {
    console.error(
      '[create-link-token] error:',
      error?.response?.data || error
    );

    return NextResponse.json(
      {
        error:
          error?.response?.data?.error_message ||
          'Failed to create Link token',
      },
      { status: 500 }
    );
  }
}