// Mock HTTP server và tiện ích chờ dịch vụ con khởi động, dùng chung cho các test tích hợp.
import http from 'node:http';
import net from 'node:net';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `handler(req, res, body, raw)`: `body` is the parsed JSON request, or null when it is not JSON. */
export function startMock(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          /* not JSON */
        }
        handler(req, res, body, raw);
      });
    });
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      })
    );
  });
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Polls a health URL until `isReady(response)` holds; throws after 10 seconds. */
export async function waitReady(url, isReady = (res) => res.ok) {
  for (let i = 0; i < 100; i++) {
    try {
      if (await isReady(await fetch(url))) return;
    } catch {
      /* chưa sẵn sàng */
    }
    await sleep(100);
  }
  throw new Error(`${url} không sẵn sàng kịp`);
}

/** Stops a spawned service. A child that already died (for example, its port was taken) must not hang the test file. */
export async function stopProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill('SIGTERM');
  await exited;
}
