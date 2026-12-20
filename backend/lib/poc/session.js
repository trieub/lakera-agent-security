// POC session id, renewed on every backend start and by "Restore defaults". A new backend process (including every ./scripts/bootstrap.sh run, which
// force-recreates the backend) gets a fresh id; the UI uses it to reset browser results while keeping results
// alive only within the current browser session.
import { randomBytes } from 'node:crypto';

const newSessionId = () => `poc-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
let sessionId = newSessionId();

export const getPocSessionId = () => sessionId;
export const renewPocSession = () => {
  sessionId = newSessionId();
};
