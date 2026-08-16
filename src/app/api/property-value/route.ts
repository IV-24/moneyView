// src/app/api/property-value/route.ts
//
// Server-side proxy to RentCast's AVM Value Estimate endpoint — keeps
// RENTCAST_API_KEY server-only, same pattern as PLAID_SECRET never
// touching the client. Takes an address, returns an estimated value.
//
// NOTE: RentCast's docs domain (developers.rentcast.io) is blocked by this
// environment's network egress policy, so the exact response field names
// below (price / priceRangeLow / priceRangeHigh) are our best-confidence
// read of their publicly documented AVM contract, not independently
// confirmed against a live response yet. On an unexpected shape we log the
// raw response and return it in the error so it's inspectable via Vercel
// logs instead of silently mismapping a dollar value.

import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  try {
    const apiKey = process.env.RENTCAST_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'RENTCAST_API_KEY not configured' }, { status: 500 });
    }

    const { address } = await request.json();
    if (!address || typeof address !== 'string') {
      return NextResponse.json({ error: 'address is required' }, { status: 400 });
    }

    const url = `https://api.rentcast.io/v1/avm/value?address=${encodeURIComponent(address)}`;
    const response = await fetch(url, {
      headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
    });

    const data = await response.json();

    if (!response.ok) {
      console.error('[property-value] RentCast error:', response.status, JSON.stringify(data));
      return NextResponse.json(
        { error: data?.message || `RentCast request failed (${response.status})`, raw: data },
        { status: response.status },
      );
    }

    const price = data?.price;
    if (typeof price !== 'number') {
      console.error('[property-value] Unexpected RentCast response shape:', JSON.stringify(data));
      return NextResponse.json(
        { error: 'Unexpected response shape from RentCast — see server logs', raw: data },
        { status: 502 },
      );
    }

    return NextResponse.json({
      value: price,
      rangeLow: typeof data?.priceRangeLow === 'number' ? data.priceRangeLow : null,
      rangeHigh: typeof data?.priceRangeHigh === 'number' ? data.priceRangeHigh : null,
    });
  } catch (error) {
    console.error('[property-value] Unhandled error:', error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
