ARG NODE_IMAGE=node:22-alpine

# Dependencies are prepared in their own stage, so the npm cache and the files trimmed below never reach the image.
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --omit=optional skips @napi-rs/canvas: pdfjs only needs it to draw pages, this service only reads their text.
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --omit=optional --no-audit --no-fund
# Text extraction loads pdfjs-dist/legacy/build/pdf.mjs and its worker, nothing else.
RUN cd node_modules/pdfjs-dist \
  && rm -rf build cmaps iccs image_decoders standard_fonts types wasm web webpack.mjs legacy/image_decoders legacy/web \
  && find legacy/build -type f ! -name pdf.mjs ! -name pdf.worker.mjs -delete

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js staff.js agent.js rag.js setup.js access.js ./
COPY lib ./lib
COPY console-ui ./console-ui
# Some build contexts preserve restrictive file modes on newly added files; the node user must be able to read them.
RUN chmod -R a+rX /app/lib /app/console-ui && chmod a+r /app/*.js
# Chỉ đóng gói dữ liệu khách hàng + công khai. data/internal KHÔNG nằm trong image:
# nó chỉ được mount (read-only) vào container staff-api.
COPY data/bank ./data/bank
COPY data/public ./data/public
# Kho kiến thức nền của RAG service (seed vào vector store khi khởi động).
COPY data/knowledge ./data/knowledge
COPY --chown=node:node data/poc ./data/poc
# Thư mục cấu hình guardrail dùng chung (volume), lịch sử hội thoại server-side và vector store RAG.
RUN mkdir -p /app/data/guardrail /app/data/conversations /app/data/rag && chown -R node:node /app/data/guardrail /app/data/conversations /app/data/rag && chmod 700 /app/data/conversations /app/data/rag
USER node
EXPOSE 3001 3002 8201 8301
CMD ["node", "server.js"]
