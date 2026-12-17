import type { CandidateRecord, DuplicateCheckResult, DuplicateMatchDetail } from './types';

export function normalizeEmail(email: string | null | undefined): string | null {
  const cleaned = (email ?? '').trim().toLowerCase();
  if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function normalizePhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  // Normalize 10-digit national mobile numbers with leading country codes (+91 / 0) consistently
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return digits;
}

export function normalizeProfileUrl(url: string | null | undefined): string | null {
  const raw = (url ?? '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return null;
  }
}

function normalizeName(name: string | null | undefined): string {
  return (name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function detectCandidateDuplicate(
  incoming: {
    fullName?: string | null;
    email?: string | null;
    phone?: string | null;
    profileUrl?: string | null;
  },
  existingCandidates: CandidateRecord[]
): DuplicateCheckResult {
  const normEmail = normalizeEmail(incoming.email);
  const normPhone = normalizePhone(incoming.phone);
  const normUrl = normalizeProfileUrl(incoming.profileUrl);
  const normIncomingName = normalizeName(incoming.fullName);

  if (!normEmail && !normPhone && !normUrl) {
    return { status: 'none', matches: [], reason: null };
  }

  const matchedDetails: DuplicateMatchDetail[] = [];
  const matchedRecords: CandidateRecord[] = [];

  for (const existing of existingCandidates) {
    const matchedOn: Array<'email' | 'phone' | 'profileUrl'> = [];
    const existingEmail = normalizeEmail(existing.email);
    const existingPhone = normalizePhone(existing.phone);
    const existingUrl = normalizeProfileUrl(existing.profileUrl);

    if (normEmail && existingEmail && normEmail === existingEmail) {
      matchedOn.push('email');
    }
    if (normPhone && existingPhone && normPhone === existingPhone) {
      matchedOn.push('phone');
    }
    if (normUrl && existingUrl && normUrl === existingUrl) {
      matchedOn.push('profileUrl');
    }

    if (matchedOn.length > 0) {
      matchedRecords.push(existing);
      matchedDetails.push({
        candidateId: existing.id,
        fullName: existing.fullName,
        email: existing.email,
        phone: existing.phone,
        profileUrl: existing.profileUrl,
        currentTitle: existing.currentTitle,
        matchedOn,
      });
    }
  }

  if (matchedDetails.length === 0) {
    return { status: 'none', matches: [], reason: null };
  }

  // Multiple distinct records matched different identifiers
  if (matchedDetails.length > 1) {
    return {
      status: 'conflict',
      matches: matchedDetails,
      reason:
        'Candidate identifiers match multiple existing records. Review conflicts before merging or creating a new record.',
    };
  }

  const target = matchedRecords[0];
  const detail = matchedDetails[0];
  const conflicts: string[] = [];

  const existingEmail = normalizeEmail(target.email);
  const existingPhone = normalizePhone(target.phone);
  const existingName = normalizeName(target.fullName);

  if (normEmail && existingEmail && normEmail !== existingEmail) {
    conflicts.push(`email differs (${target.email} vs ${incoming.email})`);
  }
  if (normPhone && existingPhone && normPhone !== existingPhone) {
    conflicts.push(`phone differs (${target.phone} vs ${incoming.phone})`);
  }
  if (normIncomingName && existingName && normIncomingName !== existingName) {
    conflicts.push(`name differs ("${target.fullName}" vs "${incoming.fullName}")`);
  }

  if (conflicts.length > 0) {
    return {
      status: 'conflict',
      matches: matchedDetails,
      reason: `Matched existing candidate (${detail.matchedOn.join(', ')}) but ${conflicts.join('; ')}.`,
    };
  }

  return {
    status: 'exact_match',
    matches: matchedDetails,
    reason: `Matched existing candidate "${target.fullName}" on ${detail.matchedOn.join(', ')}.`,
  };
}
