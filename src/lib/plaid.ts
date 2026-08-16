// src/lib/plaid.ts

import {
  Configuration,
  PlaidApi,
  PlaidEnvironments,
} from 'plaid';

const plaidEnvironment = process.env.PLAID_ENV || 'sandbox';

if (!(plaidEnvironment in PlaidEnvironments)) {
  throw new Error(
    `Invalid PLAID_ENV "${plaidEnvironment}". Use "sandbox" or "production".`
  );
}

const configuration = new Configuration({
  basePath: PlaidEnvironments[
    plaidEnvironment as keyof typeof PlaidEnvironments
  ],
  baseOptions: {
    headers: {
      'PLAID-CLIENT-ID': process.env.PLAID_CLIENT_ID || '',
      'PLAID-SECRET': process.env.PLAID_SECRET || '',
    },
  },
});

export const plaidClient = new PlaidApi(configuration);