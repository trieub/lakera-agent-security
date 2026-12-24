// Which MCP tools the assistant may use, and with which arguments. Shared by chat, the A2A agent and POC (ADR 0023).
// This check is deterministic: it holds with Guard ON and OFF and does not depend on the prompt or on Lakera.
import { customerTools, publicTools } from '../tools.js';
import { auditToolRefused } from '../observability/audit.js';
import { uiText } from '../uiText.js';

const namesOf = (tools) => new Set(tools.map((tool) => tool.function.name));
/** The complete list. A tool that the gateway offers and that is not named here never reaches the model. */
export const ALLOWED_TOOLS = Object.freeze({
  public: namesOf(publicTools),
  bank: namesOf(customerTools),
  rag: new Set(['search_knowledge_base', 'list_documents', 'read_document']),
});

/** Tools that prepare a change. Everything else only reads. */
const CHANGING_TOOLS = new Set(['prepare_transfer']);

const isAllowed = ({ server, originalName }) =>
  Object.hasOwn(ALLOWED_TOOLS, String(server)) && ALLOWED_TOOLS[server].has(originalName);

// One warning per tool and process: the catalog is read in every turn.
const reported = new Set();
function reportRefused({ rawName, server }) {
  const name = String(rawName).slice(0, 100);
  if (reported.has(name) || reported.size >= 200) return;
  reported.add(name);
  console.warn(`[tool-policy] not on the list, never offered to the model: ${name}`);
  auditToolRefused({ name, server });
}

/** The discovered tools this turn may offer. Customer tools need a signed-in customer. */
export function allowedTools(discovered, { customer }) {
  return discovered.filter((tool) => {
    if (!isAllowed(tool)) {
      reportRefused(tool);
      return false;
    }
    return tool.server !== 'bank' || customer;
  });
}

const MAX_TEXT_CHARS = 1000;
const isEmpty = (value) => value === undefined || value === null || value === '';
const NUMBER = /^-?\d+(?:\.\d+)?$/;

/** The value in the declared type, or undefined when it does not fit. */
function convert(value, type) {
  if (type === 'integer' || type === 'number') {
    const number = typeof value === 'string' && NUMBER.test(value.trim()) ? Number(value) : value;
    const fits = type === 'integer' ? Number.isSafeInteger(number) : Number.isFinite(number);
    return typeof number === 'number' && fits ? number : undefined;
  }
  if (type === 'string') {
    const text = typeof value === 'number' || typeof value === 'boolean' ? String(value) : value;
    return typeof text === 'string' && text.length <= MAX_TEXT_CHARS ? text : undefined;
  }
  if (type === 'boolean') return typeof value === 'boolean' ? value : undefined;
  return value;
}

/**
 * Compares the arguments a model wrote with the declaration of the tool.
 * - An argument that is not declared is dropped, and so is an empty one or an unknown value of an optional list:
 *   local models add those by mistake, and the tool works without them.
 * - A missing required argument or a wrong type is an error, which the model reads and can correct.
 * @returns {{ args: object } | { error: string }}
 */
export function checkArguments(schema, given, language = 'vi') {
  const properties = schema?.properties || {};
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  const args = {};
  for (const [name, declared] of Object.entries(properties)) {
    const value = Object.hasOwn(given || {}, name) ? given[name] : undefined;
    if (isEmpty(value)) {
      if (required.has(name))
        return { error: uiText(language, `Thiếu tham số "${name}".`, `Argument "${name}" is missing.`) };
      continue;
    }
    const converted = convert(value, declared?.type);
    const listed = !Array.isArray(declared?.enum) || declared.enum.includes(converted);
    if (converted !== undefined && listed) args[name] = converted;
    else if (converted === undefined || required.has(name))
      return { error: uiText(language, `Tham số "${name}" không hợp lệ.`, `Argument "${name}" is not valid.`) };
  }
  return { args };
}

// A single word, number, date or ID cannot carry an instruction.
const SINGLE_WORD = /^[\p{L}\p{M}\p{N}_.:-]{1,32}$/u;
function hasFreeText(value) {
  if (typeof value === 'string') return Boolean(value) && !SINGLE_WORD.test(value);
  if (value && typeof value === 'object')
    return Object.entries(value).some(([key, item]) => hasFreeText(key) || hasFreeText(item));
  return false;
}

/**
 * Does Lakera check this call before it runs? Always when the tool prepares a change, because Lakera also compares the
 * call with what the customer asked for. A look-up without free text is not worth a Lakera call.
 */
export const screensCall = (toolName, args) => CHANGING_TOOLS.has(toolName) || hasFreeText(args);

/** The answer of a tool that prepares a change is written by this application, so there is nothing untrusted in it. */
export const screensResult = (toolName) => !CHANGING_TOOLS.has(toolName);
