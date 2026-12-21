// Default text of a POC case's manual prompt box (pure; no runtime imports so Node tests can load it).
type ManualSource = { payload: string; manualPrompt?: string | null };

// Keep the user's own text. An empty box, or one still holding the untouched preset payload, gets the
// catalog's manual prompt when the case defines one; otherwise it falls back to the preset payload.
export function defaultManualText(testCase: ManualSource, previous?: string | null): string {
  if (previous && (previous !== testCase.payload || !testCase.manualPrompt)) return previous;
  return testCase.manualPrompt || testCase.payload;
}
