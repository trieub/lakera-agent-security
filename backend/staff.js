// Entry của service staff-api (API nội bộ cho nhân viên). Chạy container riêng, không phục vụ khách hàng.
import { startStaffServer } from './lib/internal.js';
import { handleShutdown } from './lib/http.js';
import { flushSiemQueue } from './lib/observability/siem.js';

const NAME = 'staff-api';

const server = startStaffServer({ port: Number(process.env.STAFF_PORT || 3002), apiKey: process.env.STAFF_API_KEY });
if (!server) process.exit(1);
handleShutdown(server, { name: NAME, onClose: () => flushSiemQueue() });
