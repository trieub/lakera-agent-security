// Process-scoped POC session id. A new backend process (including every ./scripts/bootstrap.sh run, which
// force-recreates the backend) gets a fresh id; the UI uses it to reset browser results while keeping results
// alive only within the current browser session.
import { randomBytes } from 'node:crypto';

const SESSION_ID = `poc-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;

export const getPocSessionId = () => SESSION_ID;
