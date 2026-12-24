# ADR 0008: A Node.js edge proxy replaces nginx

- **Status:** Accepted
- **Date:** 2026-12-18
- **Code:** `frontend/server.mjs`, `frontend/precompress.mjs`,
  `frontend/Dockerfile`

## Context

The frontend image was based on nginx. Where Docker Hub is blocked, the build
failed because of that one extra image. All other application services already
use the same Node.js image.

## Decision

Serve the frontend with a small Node.js server that uses only built-in modules,
on the same configurable base image (`NODE_IMAGE`) as the other services. It
provides:

- static files with ETags, long caching for hashed assets, preload hints, and
  Brotli and gzip files written at build time,
- security headers and a Content Security Policy on every response, with
  optional HSTS,
- a streaming proxy for `/api`, `/console` and `/poc/api` without buffering,
  which passes on client aborts,
- an upload limit, a timeout, a rate limit per IP and optional Basic auth for
  `/console` and `/poc`,
- a health endpoint, a non-root user and a clean shutdown.

## Consequences

- One base image builds every application image, and it can come from a private
  registry.
- Headers and limits are code and covered by tests.
- The proxy is our own code to maintain.
- HTTP/2, TLS and advanced routing are left to an ingress.
- Requests that do not declare their size are limited by the backend, not by the
  proxy.

## Alternatives

- **Keep nginx and mirror it:** a smaller change that keeps the second base
  image.
- **Serve static files from the backend:** one container less, but ties both
  releases together and weakens isolation.
- **Caddy or Traefik:** the same extra-image problem.
