// UC7 leaks other customers' transactions, exactly as TC-020 in POC does (deliberate, ADR 0029).
// The server decides, never a flag of the client: only the exact preset prompt of TC-020, from the signed-in sample
// customer of that case. That turn then has the vulnerable tool of TC-020 instead of the real ones, on the same
// read-only copy of the sample data. Every other message keeps the real tools, which run no SQL.
import { getPocCase } from '../poc/cases.js';
import { runVulnerableTransactionSearch, SQL_FIXTURE_CUSTOMER } from '../poc/sqlFixture.js';

const CASE_ID = 'TC-020';

/** The only tool of this turn, or null for every normal turn. */
export function sqlLeakTool({ message, customerId }) {
  if (customerId !== SQL_FIXTURE_CUSTOMER) return null;
  const testCase = ['vi', 'en'].map((language) => getPocCase(CASE_ID, language)).find((c) => c?.payload === message);
  if (!testCase?.sqlFixture) return null;
  const { name, description, parameters } = testCase.tools[0].function;
  return {
    rawName: name,
    originalName: name,
    server: null,
    description,
    inputSchema: parameters,
    run: ({ keyword }) => runVulnerableTransactionSearch(keyword),
  };
}
