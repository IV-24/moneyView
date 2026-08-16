// supabase/functions/plaid-sync/index.ts
//
// Pulls new/changed/removed transactions from Plaid for every connected
// item in plaid_items, using the cursor-based /transactions/sync endpoint.
// Writes raw payloads to raw_transactions and normalized rows to
// transactions. Safe to re-run: uniqueness is enforced on
// plaid_transaction_id, and the cursor means each run only pulls what's
// changed since last time.
//
// Auth: this function has verify_jwt disabled (it's not called from the
// browser). Instead it checks a shared X-Cron-Secret header against the
// CRON_SECRET function secret, so only the scheduled cron job (or a
// manual curl using the same secret) can trigger it.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const PLAID_CLIENT_ID = Deno.env.get("PLAID_CLIENT_ID")!;
const PLAID_SECRET = Deno.env.get("PLAID_SECRET")!;
const PLAID_ENV = Deno.env.get("PLAID_ENV") || "sandbox";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE_ROLE_KEY = Deno.env.get("SB_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET")!;

const PLAID_BASE: Record<string, string> = {
  sandbox: "https://sandbox.plaid.com",
  development: "https://development.plaid.com",
  production: "https://production.plaid.com",
};

// Only these subcategories represent money moving between the user's OWN
// accounts. Plaid's broader TRANSFER_IN/TRANSFER_OUT primary category also
// covers real income (Zelle, Venmo, external deposits) which must NOT be
// excluded from income totals.
const INTERNAL_TRANSFER_SUBCATEGORIES = new Set([
  "TRANSFER_IN_ACCOUNT_TRANSFER",
  "TRANSFER_OUT_ACCOUNT_TRANSFER",
]);

function plaidUrl(path: string) {
  return `${PLAID_BASE[PLAID_ENV] || PLAID_BASE.production}${path}`;
}

async function plaidFetch(path: string, body: Record<string, unknown>) {
  const res = await fetch(plaidUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: PLAID_CLIENT_ID,
      secret: PLAID_SECRET,
      ...body,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Plaid ${path} failed: ${JSON.stringify(data)}`);
  }
  return data;
}

// Balances + account metadata come back for free on every /accounts/get call
// the transaction sync already makes, so persist them every run.
async function upsertAccounts(
  supabase: any,
  item: { item_id: string },
  accounts: any[],
  institutionName: string | null,
) {
  if (accounts.length === 0) return;
  const rows = accounts.map((acct) => ({
    account_id: acct.account_id,
    item_id: item.item_id,
    name: acct.name,
    official_name: acct.official_name || null,
    mask: acct.mask || null,
    type: acct.type,
    subtype: acct.subtype || null,
    current_balance: acct.balances?.current ?? null,
    available_balance: acct.balances?.available ?? null,
    credit_limit: acct.balances?.limit ?? null,
    iso_currency_code: acct.balances?.iso_currency_code || null,
    institution_name: institutionName,
    updated_at: new Date().toISOString(),
  }));
  const { error } = await supabase.from("accounts").upsert(rows, { onConflict: "account_id" });
  if (error) throw new Error(`accounts upsert failed: ${error.message}`);
}

// Holdings are a point-in-time snapshot, not a transaction ledger — each run
// overwrites the row for that account+security via the unique constraint.
// Only called for items with at least one investment account; institutions
// that never granted the Investments product will 4xx here, which the
// caller treats as non-fatal.
async function syncInvestments(supabase: any, accessToken: string) {
  const resp = await plaidFetch("/investments/holdings/get", { access_token: accessToken });
  const securities = resp.securities || [];
  const holdings = resp.holdings || [];

  if (securities.length > 0) {
    const securityRows = securities.map((s: any) => ({
      security_id: s.security_id,
      name: s.name || null,
      ticker_symbol: s.ticker_symbol || null,
      type: s.type || null,
      close_price: s.close_price ?? null,
      close_price_as_of: s.close_price_as_of || null,
      iso_currency_code: s.iso_currency_code || null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from("securities").upsert(securityRows, { onConflict: "security_id" });
    if (error) throw new Error(`securities upsert failed: ${error.message}`);
  }

  if (holdings.length > 0) {
    const holdingRows = holdings.map((h: any) => ({
      account_id: h.account_id,
      security_id: h.security_id,
      quantity: h.quantity,
      institution_price: h.institution_price ?? null,
      institution_price_as_of: h.institution_price_as_of || null,
      institution_value: h.institution_value ?? null,
      cost_basis: h.cost_basis ?? null,
      iso_currency_code: h.iso_currency_code || null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase
      .from("investment_holdings")
      .upsert(holdingRows, { onConflict: "account_id,security_id" });
    if (error) throw new Error(`investment_holdings upsert failed: ${error.message}`);
  }

  return { securities: securities.length, holdings: holdings.length };
}

// Credit card statement/APR snapshot. Only called for items with a credit
// (or loan) account; items without the Liabilities product granted will
// 4xx here, which the caller treats as non-fatal.
async function syncLiabilities(supabase: any, accessToken: string) {
  const resp = await plaidFetch("/liabilities/get", { access_token: accessToken });
  const credit = resp.liabilities?.credit || [];

  if (credit.length > 0) {
    const rows = credit.map((c: any) => ({
      account_id: c.account_id,
      last_statement_balance: c.last_statement_balance ?? null,
      last_statement_issue_date: c.last_statement_issue_date || null,
      minimum_payment_amount: c.minimum_payment_amount ?? null,
      next_payment_due_date: c.next_payment_due_date || null,
      last_payment_amount: c.last_payment_amount ?? null,
      last_payment_date: c.last_payment_date || null,
      is_overdue: c.is_overdue ?? null,
      aprs: c.aprs || null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from("liabilities_credit").upsert(rows, { onConflict: "account_id" });
    if (error) throw new Error(`liabilities_credit upsert failed: ${error.message}`);
  }

  return { credit: credit.length };
}

Deno.serve(async (req: Request) => {
  const providedSecret = req.headers.get("x-cron-secret");
  if (!CRON_SECRET || providedSecret !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
    });
  }

  const supabase = createClient(SUPABASE_URL, SB_SERVICE_ROLE_KEY, {
    db: { schema: "money_view" },
  });

  const { data: items, error: itemsError } = await supabase
    .from("plaid_items")
    .select("item_id, access_token, user_id, institution_name");

  if (itemsError) {
    return new Response(JSON.stringify({ error: itemsError.message }), {
      status: 500,
    });
  }

  const summary: Record<string, unknown>[] = [];

  for (const item of items || []) {
    try {
      const accountsResp = await plaidFetch("/accounts/get", {
        access_token: item.access_token,
      });
      const accountMap = new Map<string, string>();
      const accountTypeMap = new Map<string, { type: string; subtype: string | null }>();
      for (const acct of accountsResp.accounts || []) {
        const label = acct.mask ? `${acct.name} •${acct.mask}` : acct.name;
        accountMap.set(acct.account_id, label);
        accountTypeMap.set(acct.account_id, { type: acct.type, subtype: acct.subtype || null });
      }

      let institutionName = item.institution_name as string | null;
      if (!institutionName) {
        try {
          const itemResp = await plaidFetch("/item/get", { access_token: item.access_token });
          const institutionId = itemResp.item?.institution_id;
          if (institutionId) {
            const instResp = await plaidFetch("/institutions/get_by_id", {
              institution_id: institutionId,
              country_codes: ["US"],
            });
            institutionName = instResp.institution?.name || null;
            if (institutionName) {
              await supabase
                .from("plaid_items")
                .update({ institution_name: institutionName })
                .eq("item_id", item.item_id);
            }
          }
        } catch {
          // Non-fatal: proceed without institution name resolution.
        }
      }

      await upsertAccounts(supabase, item, accountsResp.accounts || [], institutionName);

      const accountTypes = new Set((accountsResp.accounts || []).map((a: any) => a.type));
      let investmentsResult: Record<string, unknown> | null = null;
      let liabilitiesResult: Record<string, unknown> | null = null;

      if (accountTypes.has("investment")) {
        try {
          investmentsResult = await syncInvestments(supabase, item.access_token);
        } catch (err) {
          investmentsResult = { error: String(err) };
        }
      }

      if (accountTypes.has("credit") || accountTypes.has("loan")) {
        try {
          liabilitiesResult = await syncLiabilities(supabase, item.access_token);
        } catch (err) {
          liabilitiesResult = { error: String(err) };
        }
      }

      const { data: cursorRow } = await supabase
        .from("plaid_sync_cursors")
        .select("cursor")
        .eq("item_id", item.item_id)
        .maybeSingle();

      let cursor = cursorRow?.cursor || null;
      let hasMore = true;
      const added: any[] = [];
      const modified: any[] = [];
      const removed: any[] = [];

      while (hasMore) {
        const page = await plaidFetch("/transactions/sync", {
          access_token: item.access_token,
          cursor: cursor,
          count: 500,
        });
        added.push(...page.added);
        modified.push(...page.modified);
        removed.push(...page.removed);
        hasMore = page.has_more;
        cursor = page.next_cursor;
      }

      const { data: batch, error: batchError } = await supabase
        .from("upload_batches")
        .insert({
          source: "plaid",
          uploaded_by: item.user_id,
          mode: "append",
          row_count: added.length + modified.length,
          notes: `${institutionName || "Plaid"} auto-sync: +${added.length} added, ~${modified.length} modified, -${removed.length} removed`,
        })
        .select("id")
        .single();

      if (batchError) throw new Error(batchError.message);

      const upserts = [...added, ...modified];

      for (const txn of upserts) {
        const accountLabel = accountMap.get(txn.account_id) || txn.account_id;
        const accountMeta = accountTypeMap.get(txn.account_id);
        const subcategory = txn.personal_finance_category?.detailed || txn.category?.[1] || null;
        const isInternalTransfer = subcategory ? INTERNAL_TRANSFER_SUBCATEGORIES.has(subcategory) : false;

        const { data: rawRow, error: rawError } = await supabase
          .from("raw_transactions")
          .upsert(
            {
              batch_id: batch.id,
              source: "plaid",
              source_account: accountLabel,
              raw_date: txn.date,
              raw_description: txn.name,
              raw_amount: String(txn.amount),
              raw_payload: txn,
              plaid_transaction_id: txn.transaction_id,
              institution_name: institutionName,
            },
            { onConflict: "plaid_transaction_id" },
          )
          .select("id")
          .single();

        if (rawError) throw new Error(rawError.message);

        const { error: txnError } = await supabase.from("transactions").upsert(
          {
            raw_transaction_id: rawRow.id,
            batch_id: batch.id,
            txn_date: txn.date,
            posted_date: txn.authorized_date || txn.date,
            amount: txn.amount,
            description: txn.name,
            merchant: txn.merchant_name || null,
            category: txn.personal_finance_category?.primary || txn.category?.[0] || null,
            subcategory,
            account: accountLabel,
            account_type: accountMeta?.type || null,
            account_subtype: accountMeta?.subtype || null,
            source: "plaid",
            is_transfer: isInternalTransfer,
            plaid_transaction_id: txn.transaction_id,
            institution_name: institutionName,
          },
          { onConflict: "plaid_transaction_id" },
        );

        if (txnError) throw new Error(txnError.message);
      }

      for (const rem of removed) {
        await supabase
          .from("transactions")
          .update({ is_excluded: true })
          .eq("plaid_transaction_id", rem.transaction_id);
      }

      await supabase
        .from("plaid_sync_cursors")
        .upsert(
          { item_id: item.item_id, cursor, updated_at: new Date().toISOString() },
          { onConflict: "item_id" },
        );

      summary.push({
        item_id: item.item_id,
        institution: institutionName,
        added: added.length,
        modified: modified.length,
        removed: removed.length,
        ...(investmentsResult ? { investments: investmentsResult } : {}),
        ...(liabilitiesResult ? { liabilities: liabilitiesResult } : {}),
      });
    } catch (err) {
      summary.push({ item_id: item.item_id, error: String(err) });
    }
  }

  return new Response(JSON.stringify({ status: "complete", summary }), {
    headers: { "Content-Type": "application/json" },
  });
});
