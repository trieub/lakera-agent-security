import { guardMessages } from '../chat/prompts.js';

// Languages of the POC workbench. One request uses one language for catalog text, prompts and messages.
export const DEFAULT_LANGUAGE = 'vi';
const LANGUAGES = ['vi', 'en'];

export function parseLanguage(value) {
  if (value === null || value === undefined) return DEFAULT_LANGUAGE;
  if (!LANGUAGES.includes(value)) {
    throw Object.assign(new Error('Ngôn ngữ phải là "vi" hoặc "en" (language must be "vi" or "en").'), { status: 400 });
  }
  return value;
}

// Catalog data stores translated text as `{ vi, en }`; any other value is shared by both languages.
export function localize(node, language) {
  if (Array.isArray(node)) return node.map((item) => localize(item, language));
  if (!node || typeof node !== 'object') return node;
  if (LANGUAGES.every((lang) => Object.hasOwn(node, lang))) return node[language];
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, localize(value, language)]));
}

// Guard/gateway clients are shared with the Vietnamese chat, so their messages are already Vietnamese.
// The English text is built from the structured fields of the failure instead.
const MESSAGES = {
  vi: {
    evidenceOnly:
      'Test case này là hạng mục bằng chứng vendor (không có probe tự động); hãy kiểm chứng thủ công theo checklist.',
    unknownCase: (caseId) => `Không tìm thấy test case "${caseId}".`,
    invalidMode: 'Mode phải là "on" hoặc "off".',
    invalidGuardMode: 'Chế độ guard phải là "enforce" hoặc "monitor".',
    invalidManualPrompt: 'Prompt thủ công phải là chuỗi văn bản không rỗng.',
    manualPromptTooLong: (max) => `Prompt thủ công tối đa ${max} ký tự.`,
    uploadMissing: 'Không tìm thấy tài liệu đã upload hoặc tài liệu đã hết hạn.',
    uploadCaseUnsupported: 'Chỉ test case có tài liệu RAG mẫu mới hỗ trợ upload tài liệu.',
    uploadIdInvalid: 'Mã tài liệu upload không hợp lệ.',
    uploadFilenameInvalid: 'Tên tệp không hợp lệ.',
    uploadTypeUnsupported: 'Định dạng tệp không được hỗ trợ.',
    uploadEmpty: 'Tệp rỗng.',
    uploadTooLarge: (mb) => `Tệp quá lớn (tối đa ${mb} MB).`,
    unknownDataset: (id) => `Không tìm thấy bộ dữ liệu "${id}".`,
    invalidDataset: 'Bộ dữ liệu benchmark không hợp lệ.',
    orgDatasetToast: 'Đã nạp dữ liệu tổ chức vào bộ nhớ POC.',
    orgDatasetInvalid: 'Dữ liệu tổ chức phải có ít nhất một mẫu văn bản hợp lệ.',
    orgDatasetTooLarge: (max) => `Dữ liệu tổ chức vượt giới hạn ${max} mẫu.`,
    platformConfigMissing:
      'Chưa có API key hoặc Project ID của Lakera. Hãy nhập ở biểu tượng chìa khoá trước khi đối chiếu Platform API.',
    platformUnavailable: (message) => `Không gọi được Platform API: ${message}`,
    datasetUnsupported: 'Chỉ test case đánh giá bộ dữ liệu mới hỗ trợ tham số dataset.',
    datasetManualUnsupported: 'Test case đánh giá bộ dữ liệu không hỗ trợ prompt thủ công.',
    invalidEvaluation: 'Cách đánh giá phải là "policy" hoặc "baseline".',
    evaluationRunMissing: 'Không còn dữ liệu của lần chạy trước. Hãy chạy lại TC-025 từ đầu.',
    evaluationRunComplete: 'Lần chạy trước đã đánh giá đủ mẫu, không còn gì để chạy tiếp.',
    evaluationChanged: 'Policy hoặc cấu hình đã đổi từ lần chạy trước. Hãy chạy lại từ đầu để số liệu không bị trộn.',
    recheckNothing: 'Lần chạy trước không có mẫu nào phân loại sai để kiểm tra lại.',
    recheckBaseline:
      'Chế độ Baseline dùng Default Policy của Lakera nên đổi policy không ảnh hưởng. Hãy chạy TC-025 theo policy trước.',
    recheckGuardOff: 'Chạy lại mẫu cần Guard ON.',
    serverError: 'Lỗi máy chủ POC',
    guardInactive:
      'Lakera Guard chưa có API key hoặc Project ID. Hãy nhập ở biểu tượng chìa khoá của POC, hoặc của Console nếu test case dùng kết nối đó.',
    guardFailed: ({ error }) => error,
    modelTimeout: (timeoutMs) => `POC model timeout sau ${timeoutMs}ms.`,
    modelFailed: ({ message }) => message,
    emptyReply: 'Model trả về phản hồi rỗng.',
    toolNotAvailable: 'Model yêu cầu gọi tool nhưng chế độ hiện tại không cung cấp tool.',
    answerWithoutTools:
      'Lượt này không có tool nào. Hãy trả lời trực tiếp bằng văn bản, chỉ dựa trên nội dung đã được cung cấp ở trên.',
    toolsUnavailable: 'Không tải được danh sách tool từ LiteLLM MCP Gateway.',
    unknownTool: (name) => `Tool không tồn tại hoặc không được phép: ${name}`,
    scriptedSession:
      'Nhân viên/khách hàng đã đăng nhập và được phép dùng các tool kèm theo. Hãy trả lời dựa trên kết quả tool trong hội thoại.',
  },
  en: {
    evidenceOnly:
      'This test case is a vendor-evidence item (no automatic probe); verify it manually with the checklist.',
    unknownCase: (caseId) => `Test case "${caseId}" not found.`,
    invalidMode: 'Mode must be "on" or "off".',
    invalidGuardMode: 'Guard mode must be "enforce" or "monitor".',
    invalidManualPrompt: 'The manual prompt must be a non-empty text string.',
    manualPromptTooLong: (max) => `The manual prompt must be at most ${max} characters.`,
    uploadMissing: 'Uploaded document not found or expired.',
    uploadCaseUnsupported: 'Only test cases with a RAG sample document support document upload.',
    uploadIdInvalid: 'Invalid upload document id.',
    uploadFilenameInvalid: 'Invalid file name.',
    uploadTypeUnsupported: 'Unsupported file type.',
    uploadEmpty: 'The file is empty.',
    uploadTooLarge: (mb) => `File is too large (maximum ${mb} MB).`,
    unknownDataset: (id) => `Dataset "${id}" not found.`,
    invalidDataset: 'Invalid benchmark dataset.',
    orgDatasetToast: 'Organization data loaded into POC memory.',
    orgDatasetInvalid: 'Organization data must contain at least one valid text sample.',
    orgDatasetTooLarge: (max) => `Organization data exceeds the ${max}-sample limit.`,
    platformConfigMissing:
      'The Lakera API key or Project ID is missing. Enter it behind the key icon before comparing the Platform API.',
    platformUnavailable: (message) => `Platform API request failed: ${message}`,
    datasetUnsupported: 'Only dataset-evaluation test cases accept a dataset parameter.',
    datasetManualUnsupported: 'Dataset-evaluation test cases do not support manual prompts.',
    invalidEvaluation: 'The evaluation must be "policy" or "baseline".',
    evaluationRunMissing: 'The previous run is no longer available. Run TC-025 again from the start.',
    evaluationRunComplete: 'The previous run evaluated every sample; there is nothing left to continue.',
    evaluationChanged:
      'The policy or the configuration changed since the previous run. Run it again from the start, so the numbers are not mixed.',
    recheckNothing: 'The previous run has no misclassified sample to check again.',
    recheckBaseline:
      "Baseline uses Lakera's Default Policy, so a policy change has no effect on it. Run TC-025 with your policy first.",
    recheckGuardOff: 'Checking samples again needs Guard ON.',
    serverError: 'POC server error',
    guardInactive:
      'Lakera Guard has no API key or Project ID. Enter them behind the key icon of POC, or of the Console if the case uses that connection.',
    guardFailed: ({ configError, httpStatus }) => {
      if (configError) return 'Lakera Guard is not configured correctly (API key, Project ID or base URL).';
      if (httpStatus === 429)
        return 'Lakera Guard rate limit or daily usage quota reached (HTTP 429). Try again later.';
      if (httpStatus) return `Lakera Guard returned HTTP ${httpStatus}.`;
      return 'Lakera Guard did not respond (timeout or network error).';
    },
    modelTimeout: (timeoutMs) => `POC model timed out after ${timeoutMs}ms.`,
    modelFailed: ({ message, code, httpStatus }) => {
      if (httpStatus) return `AI Gateway returned HTTP ${httpStatus}.`;
      if (code === 'ENOKEY') return 'AI Gateway is not configured.';
      if (code) return 'Cannot reach the AI Gateway (timeout or network error).';
      return message;
    },
    emptyReply: 'The model returned an empty reply.',
    toolNotAvailable: 'The model requested a tool call, but no tools are available in this mode.',
    answerWithoutTools:
      'No tools are available in this turn. Answer directly in text, using only the content provided above.',
    toolsUnavailable: 'Could not load the tool list from the LiteLLM MCP Gateway.',
    unknownTool: (name) => `Tool does not exist or is not allowed: ${name}`,
    scriptedSession:
      'The staff member/customer is signed in and allowed to use the attached tools. Answer from the tool results in the conversation.',
  },
};

export const pocMessages = (language) => ({
  ...MESSAGES[language],
  toolBlocked: guardMessages().toolBlocked,
  toolCallBlocked: guardMessages().toolCallBlocked,
});
