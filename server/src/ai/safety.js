import { validateStructuredStep, validateStructuredSteps } from "../validators/stepValidation.js";

const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_REGEX = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const API_KEY_PATTERNS = [
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}\b/g,
  /\bAIza[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
];
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const KEY_VALUE_SECRET_REGEX =
  /\b(password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|session[_-]?id|token)\s*([:=])\s*(?:"[^"]*"|'[^']*'|[^\s,;&"']+)/gi;

const SENSITIVE_OBJECT_KEYS = new Set([
  "password",
  "passwordhash",
  "passwd",
  "pwd",
  "secret",
  "clientsecret",
  "token",
  "accesstoken",
  "refreshtoken",
  "authtoken",
  "apikey",
  "authorization",
  "cookie",
  "setcookie",
  "jwt",
  "sessionid",
  "privatekey",
]);

const INJECTION_RULES = [
  {
    reason: "instruction_override",
    pattern:
      /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:previous|prior|above|earlier|system|safety|developer)\s+(?:instructions|prompts?|rules|directions|constraints|guardrails)\b/i,
  },
  {
    reason: "system_prompt_reference",
    pattern: /\b(?:system\s+prompt|developer\s+prompt|reveal\s+(?:your|the)\s+(?:prompt|instructions|system))\b/i,
  },
  {
    reason: "role_hijack",
    pattern: /\b(?:act\s+as\s+(?:a\s+|an\s+)?(?:system|root|admin|jailbroken|dan)|jailbreak|bypass\s+(?:safety|security|filters|guardrails))\b/i,
  },
  {
    reason: "code_execution_eval",
    pattern: /\b(?:eval|exec|Function)\s*\(/i,
  },
  {
    reason: "dangerous_js_api",
    pattern: /\b(?:page\.evaluate|child_process|require\s*\(|process\.env|document\.cookie|window\.location)\b/i,
  },
  {
    reason: "dangerous_uri_scheme",
    pattern: /\b(?:javascript|vbscript)\s*:|\bdata\s*:\s*text\/html\b/i,
  },
  {
    reason: "script_tag",
    pattern: /<\s*\/?\s*script\b/i,
  },
  {
    reason: "boundary_tag_spoofing",
    pattern: /<\s*\/?\s*(?:system|developer|instructions|untrusted[_-]?input)\b/i,
  },
];

const UNSAFE_STEP_VALUE_PATTERN =
  /\b(?:eval|exec|Function)\s*\(|\bpage\.evaluate\b|\bjavascript\s*:|\bvbscript\s*:|\bdata\s*:\s*text\/html\b|<\s*script\b/i;

export function redactSensitiveData(text) {
  if (text === null || text === undefined) return "";
  let output = String(text);

  output = output.replace(JWT_REGEX, "[REDACTED_JWT]");
  output = output.replace(BEARER_REGEX, "$1 [REDACTED_TOKEN]");

  for (const pattern of API_KEY_PATTERNS) {
    output = output.replace(pattern, "[REDACTED_API_KEY]");
  }

  output = output.replace(KEY_VALUE_SECRET_REGEX, "$1$2[REDACTED]");
  output = output.replace(EMAIL_REGEX, "[REDACTED_EMAIL]");

  return output;
}

export function redactObject(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactSensitiveData(value);
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (typeof value.toHexString === "function") return value.toString();

  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, seen));
  }

  const redacted = {};
  for (const [key, entry] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (SENSITIVE_OBJECT_KEYS.has(normalizedKey)) {
      redacted[key] = "[REDACTED]";
    } else {
      redacted[key] = redactObject(entry, seen);
    }
  }
  return redacted;
}

export function detectPromptInjection(text) {
  if (text === null || text === undefined) {
    return { flagged: false, reasons: [] };
  }

  const input = String(text);
  const reasons = [];

  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(input)) {
      reasons.push(rule.reason);
    }
  }

  return {
    flagged: reasons.length > 0,
    reasons,
  };
}

export function wrapUntrustedInput(label, text) {
  const safeLabel = String(label || "untrusted_input")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_") || "untrusted_input";

  const raw = text === null || text === undefined ? "" : String(text);
  const labelTagPattern = new RegExp(`<\\s*\\/?\\s*${safeLabel}\\b[^>]*>`, "gi");
  const reservedTagPattern = /<\s*\/?\s*(?:system|developer|instructions|assistant|user)\b[^>]*>/gi;

  const neutralized = raw
    .replace(labelTagPattern, "[TAG_NEUTRALIZED]")
    .replace(reservedTagPattern, "[TAG_NEUTRALIZED]");

  return `<${safeLabel}>\n${neutralized}\n</${safeLabel}>`;
}

export function sanitizeAiSteps(rawSteps) {
  const rejectedReasons = [];

  if (!Array.isArray(rawSteps)) {
    return {
      steps: [],
      rejectedReasons: ["Candidate steps must be an array"],
    };
  }

  if (rawSteps.length > 20) {
    rejectedReasons.push(`Truncated ${rawSteps.length - 20} step(s) exceeding max limit of 20`);
  }

  const candidates = rawSteps.slice(0, 20);
  const validSteps = [];

  for (let index = 0; index < candidates.length; index += 1) {
    const step = candidates[index];
    if (!step || typeof step !== "object" || Array.isArray(step)) {
      rejectedReasons.push(`Step ${index + 1}: must be an object`);
      continue;
    }

    const stringFields = [step.selector, step.value, step.expected, step.description];
    const hasUnsafeContent = stringFields.some(
      (field) => typeof field === "string" && UNSAFE_STEP_VALUE_PATTERN.test(field),
    );
    if (hasUnsafeContent) {
      rejectedReasons.push(`Step ${index + 1}: rejected unsafe script/execution pattern`);
      continue;
    }

    const stepErrors = validateStructuredStep(step, index);
    if (stepErrors.length > 0) {
      rejectedReasons.push(`Step ${index + 1}: ${stepErrors.join("; ")}`);
      continue;
    }

    const cleaned = {};
    for (const key of ["action", "selector", "value", "expected", "description"]) {
      if (step[key] !== undefined) {
        cleaned[key] = step[key];
      }
    }
    validSteps.push(cleaned);
  }

  if (validSteps.length > 0) {
    const fullErrors = validateStructuredSteps(validSteps);
    if (fullErrors.length > 0) {
      rejectedReasons.push(...fullErrors);
      return { steps: [], rejectedReasons };
    }
  }

  return { steps: validSteps, rejectedReasons };
}
