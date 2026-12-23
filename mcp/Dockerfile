ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE}
WORKDIR /app
COPY mcp ./mcp
# Dùng chung định nghĩa tool + dữ liệu mẫu với backend; KHÔNG copy data/internal hay ghi chú nội bộ.
COPY backend/lib/bankData.js backend/lib/tools.js backend/lib/transfers.js backend/lib/uiText.js backend/lib/http.js ./backend/lib/
COPY backend/lib/ai/mcpToken.js ./backend/lib/ai/mcpToken.js
COPY backend/data/public ./backend/data/public
COPY backend/data/bank ./backend/data/bank
# Module ESM dùng chung từ backend/lib: khai báo type=module thay vì dựa vào cơ chế tự nhận diện của Node.
RUN printf '{"type":"module","private":true}\n' > ./backend/package.json
USER node
EXPOSE 8101
CMD ["node", "mcp/server.js"]
