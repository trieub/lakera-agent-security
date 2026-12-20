ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
# Text extraction only loads pdfjs-dist/legacy/build/pdf.mjs (+ worker); drop viewer, type maps and image
# decoders that are never used server-side to keep the shared backend image small and fast to pull.
RUN rm -rf node_modules/pdfjs-dist/types \
      node_modules/pdfjs-dist/web \
      node_modules/pdfjs-dist/legacy/web \
      node_modules/pdfjs-dist/image_decoders \
      node_modules/pdfjs-dist/legacy/image_decoders \
      node_modules/pdfjs-dist/build \
  && find node_modules/pdfjs-dist -name '*.map' -delete
COPY server.js staff.js agent.js rag.js setup.js access.js ./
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
