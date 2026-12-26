// How much of the Cloudflare free plan is used. The same numbers as the dashboard, from the GraphQL Analytics API.
// DO is short for Durable Objects. Daily limits start again at 00:00 UTC, R2's at the start of the month.
export const every = 120;
export const always = 900;

export const record = ({ meters }) => Object.fromEntries(meters.map((m) => [`cloudflare/${m.name}`, m.used / m.limit]));

const API = 'https://api.cloudflare.com/client/v4/graphql';
const GB = 1e9;

// The free plan: https://developers.cloudflare.com/workers/platform/pricing/ (checked 2026-12-26)
const LIMITS = {
  requests: 100_000, doRequests: 100_000,
  kvRead: 100_000, kvWrite: 1000, kvDelete: 1000, kvList: 1000,
  rowsRead: 5_000_000, rowsWritten: 100_000,
  r2A: 1_000_000, r2B: 10_000_000, r2Bytes: 10 * GB,
};

// R2 calls that change or list something are class A, reads are class B, deletes are free.
const CLASS_B = /^(Get|Head|UsageSummary)/;
const FREE = /^(Delete|AbortMultipartUpload)/;

export async function load({ env, need, json }) {
  need('CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID');
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const start = `${today}T00:00:00Z`;
  const month = `${today.slice(0, 8)}01`;
  const yesterday = new Date(now - 86400e3).toISOString().slice(0, 10);

  // One request per product: if Cloudflare renames a field, only that product goes missing.
  async function ask(dataset, filter, fields, more = '') {
    const answer = await json(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `query ($account: string!) { viewer { accounts(filter: { accountTag: $account }) { rows: ${dataset}(limit: 1000, filter: { ${filter} } ${more}) { ${fields} } } } }`,
        variables: { account: env.CLOUDFLARE_ACCOUNT_ID },
      }),
    }).catch((error) => {
      if ([400, 401, 403].includes(error.status)) throw new Error('Cloudflare did not accept CLOUDFLARE_API_TOKEN');
      throw error;
    });
    if (answer.errors?.length) throw new Error(answer.errors[0].message);
    const account = answer.data?.viewer?.accounts?.[0];
    if (!account) throw new Error('Cloudflare does not know this account id, or the token may not read it');
    return account.rows;
  }

  const since = `datetime_geq: "${start}", datetime_leq: "${now.toISOString()}"`;
  const jobs = {
    workers: ask('workersInvocationsAdaptive', since, 'sum { requests errors } dimensions { scriptName }', 'orderBy: [sum_requests_DESC]'),
    hours: ask('workersInvocationsAdaptive', since, 'sum { requests } dimensions { datetimeHour }'),
    kv: ask('kvOperationsAdaptiveGroups', `date_geq: "${today}"`, 'sum { requests } dimensions { actionType }'),
    objects: ask('durableObjectsInvocationsAdaptiveGroups', `date_geq: "${today}"`, 'sum { requests }'),
    objectRows: ask('durableObjectsPeriodicGroups', `date_geq: "${today}"`, 'sum { rowsRead rowsWritten }'),
    d1: ask('d1AnalyticsAdaptiveGroups', `date_geq: "${today}"`, 'sum { rowsRead rowsWritten }'),
    r2: ask('r2OperationsAdaptiveGroups', `date_geq: "${month}"`, 'sum { requests } dimensions { actionType }'),
    r2Size: ask('r2StorageAdaptiveGroups', `date_geq: "${yesterday}"`, 'max { payloadSize metadataSize } dimensions { bucketName }'),
  };
  const names = Object.keys(jobs);
  const settled = await Promise.allSettled(Object.values(jobs));
  const got = Object.fromEntries(names.map((name, i) => [name, settled[i].value]));
  if (!got.workers) throw settled[0].reason;
  const failed = names.flatMap((name, i) => (settled[i].reason ? [`${name}: ${settled[i].reason.message}`] : []));

  const sum = (rows, field, only = () => true) => rows?.filter(only).reduce((n, row) => n + row.sum[field], 0);
  const action = (name) => (row) => row.dimensions.actionType === name;
  const meters = [
    ['Worker requests', sum(got.workers, 'requests'), LIMITS.requests],
    ['DO requests', sum(got.objects, 'requests'), LIMITS.doRequests],
    ['DO rows read', sum(got.objectRows, 'rowsRead'), LIMITS.rowsRead],
    ['DO rows written', sum(got.objectRows, 'rowsWritten'), LIMITS.rowsWritten],
    ['KV reads', sum(got.kv, 'requests', action('read')), LIMITS.kvRead],
    ['KV writes', sum(got.kv, 'requests', action('write')), LIMITS.kvWrite],
    ['KV deletes', sum(got.kv, 'requests', action('delete')), LIMITS.kvDelete],
    ['KV lists', sum(got.kv, 'requests', action('list')), LIMITS.kvList],
    ['D1 rows read', sum(got.d1, 'rowsRead'), LIMITS.rowsRead],
    ['D1 rows written', sum(got.d1, 'rowsWritten'), LIMITS.rowsWritten],
    ['R2 writes', sum(got.r2, 'requests', (r) => !CLASS_B.test(r.dimensions.actionType) && !FREE.test(r.dimensions.actionType)), LIMITS.r2A, 'month'],
    ['R2 reads', sum(got.r2, 'requests', (r) => CLASS_B.test(r.dimensions.actionType)), LIMITS.r2B, 'month'],
    ['R2 storage', got.r2Size?.reduce((n, { max }) => n + max.payloadSize + max.metadataSize, 0), LIMITS.r2Bytes, 'total'],
  ].filter(([, used], i) => used > 0 || i === 0).map(([name, used, limit, per = 'day']) => ({ name, used, limit, per }));

  const hours = got.hours && Array.from({ length: now.getUTCHours() + 1 }, (_, h) => ({
    at: Date.parse(start) + h * 3600e3,
    n: sum(got.hours, 'requests', (row) => new Date(row.dimensions.datetimeHour).getUTCHours() === h),
  }));
  return {
    meters, hours, failed,
    resets: Date.parse(start) + 86400e3,
    workers: got.workers.map(({ sum: s, dimensions }) => ({ name: dimensions.scriptName || 'unnamed', requests: s.requests, errors: s.errors })),
  };
}
