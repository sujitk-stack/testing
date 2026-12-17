import type {
  BoardAdapterConfig,
  BoardPayloadResponse,
  FieldMappingRule,
  JobRequisition,
  MissingFieldIssue,
} from './types';

function readNestedValue(source: unknown, path: string): unknown {
  if (!source || typeof source !== 'object') return undefined;
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, source);
}

export function sanitizeText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .trim();
}

export function buildSourceAttributedUrl(baseUrl: string, boardId: string): string {
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set('src', boardId);
    return parsed.toString();
  } catch {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}src=${encodeURIComponent(boardId)}`;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatExperienceBand(minYears: number, maxYears: number): string {
  if (maxYears <= 1) return '0-1';
  if (minYears <= 2 && maxYears <= 5) return '2-5';
  if (minYears <= 5 && maxYears <= 8) return '5-8';
  if (minYears <= 8 && maxYears <= 12) return '8-12';
  return '12+';
}

function transformFieldValue(
  rawValue: unknown,
  rule: FieldMappingRule,
  boardId: string
): string | null {
  if (rawValue === null || rawValue === undefined) {
    return null;
  }

  switch (rule.transform) {
    case 'join_comma': {
      if (!Array.isArray(rawValue) || rawValue.length === 0) return null;
      return rawValue.map((v) => sanitizeText(String(v))).filter(Boolean).join(', ');
    }
    case 'join_bullets': {
      if (!Array.isArray(rawValue) || rawValue.length === 0) return null;
      return rawValue.map((v) => `• ${sanitizeText(String(v))}`).join('\n');
    }
    case 'salary_formatted': {
      if (typeof rawValue !== 'object') return null;
      const sal = rawValue as { min?: number; max?: number; currency?: string; period?: string };
      if (!sal.min || !sal.max || !sal.currency) return null;
      return `${sal.currency} ${sal.min.toLocaleString('en-US')} – ${sal.max.toLocaleString('en-US')} / ${sal.period ?? 'Annual'}`;
    }
    case 'experience_range': {
      if (typeof rawValue !== 'object') return null;
      const exp = rawValue as { minYears?: number; maxYears?: number };
      if (exp.minYears === undefined || exp.maxYears === undefined) return null;
      return formatExperienceBand(exp.minYears, exp.maxYears);
    }
    case 'application_url_with_src': {
      const str = sanitizeText(String(rawValue));
      if (!str) return null;
      return buildSourceAttributedUrl(str, boardId);
    }
    case 'html_paragraphs': {
      const str = sanitizeText(String(rawValue));
      if (!str) return null;
      return str
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHtml(p.trim())}</p>`)
        .join('');
    }
    default: {
      if (Array.isArray(rawValue)) {
        return rawValue.length > 0 ? sanitizeText(rawValue.join(', ')) : null;
      }
      const str = sanitizeText(String(rawValue));
      if (!str) return null;
      if (rule.optionMap && rule.optionMap[str]) {
        return rule.optionMap[str];
      }
      return str;
    }
  }
}

export function buildBoardPayload(
  job: JobRequisition,
  adapter: BoardAdapterConfig
): BoardPayloadResponse {
  const mappedValues: Record<string, string> = {};
  const missingRequiredFields: MissingFieldIssue[] = [];
  const optionalGaps: Array<{ boardFieldId: string; boardFieldLabel: string; atsField: string }> = [];

  for (const rule of adapter.fieldMappings) {
    const rawValue = readNestedValue(job, rule.atsField);
    const transformed = transformFieldValue(rawValue, rule, adapter.boardId);

    if (!transformed) {
      if (rule.required) {
        missingRequiredFields.push({
          boardFieldId: rule.boardFieldId,
          boardFieldLabel: rule.boardFieldLabel,
          atsField: rule.atsField,
          reason: `Required ATS field "${rule.atsField}" is empty or incomplete.`,
        });
      } else {
        optionalGaps.push({
          boardFieldId: rule.boardFieldId,
          boardFieldLabel: rule.boardFieldLabel,
          atsField: rule.atsField,
        });
      }
      continue;
    }

    mappedValues[rule.boardFieldId] = transformed;
  }

  return {
    jobId: job.id,
    jobTitle: job.title,
    boardId: adapter.boardId,
    adapterVersion: adapter.version,
    applicationUrl: buildSourceAttributedUrl(job.applicationBaseUrl, adapter.boardId),
    mappedValues,
    missingRequiredFields,
    optionalGaps,
    isValidForLaunch: adapter.enabled && missingRequiredFields.length === 0,
  };
}
