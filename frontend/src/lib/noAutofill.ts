/**
 * For every text field: no field here is a sign-in or an address, but password managers and email-alias extensions guess
 * so and cover the page with their popup. Each of them has its own attribute to be told so.
 */
export const NO_AUTOFILL = {
  autoComplete: 'off',
  'data-1p-ignore': 'true',
  'data-bwignore': 'true',
  'data-lpignore': 'true',
  'data-protonpass-ignore': 'true',
  'data-form-type': 'other',
} as const;
