// Link to one screened request on the Lakera dashboard (request UUID from the Guard response metadata).
export const LAKERA_REQUESTS_URL = 'https://platform.lakera.ai/dashboard/requests/';

/** Where a policy is edited and assigned by hand, for accounts without the Platform API. */
export const LAKERA_POLICIES_URL = 'https://platform.lakera.ai/dashboard/policies';
export const LAKERA_PROJECTS_URL = 'https://platform.lakera.ai/dashboard/projects';

const REQUEST_ID_RE = /^[A-Za-z0-9-]{8,120}$/;

export function lakeraRequestUrl(requestId?: string | null): string | null {
  return requestId && REQUEST_ID_RE.test(requestId) ? `${LAKERA_REQUESTS_URL}${encodeURIComponent(requestId)}` : null;
}
