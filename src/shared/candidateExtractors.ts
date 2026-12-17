import type { CandidateSourcePlatform, ExtractedCandidateDraft } from './types';

interface PlatformSelectorProfile {
  platform: CandidateSourcePlatform;
  hostPatterns: RegExp[];
  fullName: string[];
  email: string[];
  phone: string[];
  profileUrl: string[];
  currentTitle: string[];
  experienceSummary: string[];
  skills: string[];
  resumeLink: string[];
  policyNote?: string;
}

const PLATFORM_EXTRACTORS: PlatformSelectorProfile[] = [
  {
    platform: 'naukri',
    hostPatterns: [/naukri\.com/i, /naukri-sandbox/i],
    fullName: ['[data-candidate-field="fullName"]', '.candidate-name', '.user-name', 'h1'],
    email: ['[data-candidate-field="email"]', '.candidate-email', 'a[href^="mailto:"]'],
    phone: ['[data-candidate-field="phone"]', '.candidate-phone', 'a[href^="tel:"]'],
    profileUrl: ['[data-candidate-field="profileUrl"]', 'link[rel="canonical"]'],
    currentTitle: ['[data-candidate-field="currentTitle"]', '.designation', '.candidate-headline'],
    experienceSummary: ['[data-candidate-field="experienceSummary"]', '.experience-value', '.exp-summary'],
    skills: ['[data-candidate-field="skills"]', '.skill-chip', '.key-skills .chip'],
    resumeLink: ['a[data-candidate-resume="true"]', '.resume-download-link', 'a[download]'],
  },
  {
    platform: 'linkedin',
    hostPatterns: [/linkedin\.com/i, /linkedin-sandbox/i],
    fullName: ['[data-candidate-field="fullName"]', '.pv-text-details__left-panel h1', 'h1.text-heading-xlarge', 'h1'],
    email: ['[data-candidate-field="email"]', '.pv-contact-info__contact-type a[href^="mailto:"]', 'a[href^="mailto:"]'],
    phone: ['[data-candidate-field="phone"]', '.pv-contact-info__contact-type a[href^="tel:"]', 'a[href^="tel:"]'],
    profileUrl: ['[data-candidate-field="profileUrl"]', 'link[rel="canonical"]'],
    currentTitle: ['[data-candidate-field="currentTitle"]', '.pv-text-details__left-panel .text-body-medium', '.text-body-medium'],
    experienceSummary: ['[data-candidate-field="experienceSummary"]', '.experience-section .t-14', '.candidate-exp'],
    skills: ['[data-candidate-field="skills"]', '.pv-skill-category-entity__name-text', '.skill-chip'],
    resumeLink: ['a[data-candidate-resume="true"]', '.resume-download-link'],
    policyNote:
      'User-triggered extraction from open tab only. When LinkedIn masks contact or resume fields, complete them manually or use LinkedIn RSC.',
  },
  {
    platform: 'indeed',
    hostPatterns: [/indeed\.com/i, /indeed-sandbox/i],
    fullName: ['[data-candidate-field="fullName"]', '[data-testid="applicant-name"]', '.icl-u-xs-mb--xs', 'h1'],
    email: ['[data-candidate-field="email"]', '[data-testid="applicant-email"]', 'a[href^="mailto:"]'],
    phone: ['[data-candidate-field="phone"]', '[data-testid="applicant-phone"]', 'a[href^="tel:"]'],
    profileUrl: ['[data-candidate-field="profileUrl"]', 'link[rel="canonical"]'],
    currentTitle: ['[data-candidate-field="currentTitle"]', '[data-testid="applicant-headline"]', '.applicant-role'],
    experienceSummary: ['[data-candidate-field="experienceSummary"]', '[data-testid="applicant-experience"]', '.exp-summary'],
    skills: ['[data-candidate-field="skills"]', '[data-testid="applicant-skill"]', '.skill-chip'],
    resumeLink: ['a[data-candidate-resume="true"]', '[data-testid="resume-download"]', 'a[download]'],
  },
  {
    platform: 'internshala',
    hostPatterns: [/internshala\.com/i, /internshala-sandbox/i],
    fullName: ['[data-candidate-field="fullName"]', '.applicant_name', 'h1'],
    email: ['[data-candidate-field="email"]', '.applicant_email', 'a[href^="mailto:"]'],
    phone: ['[data-candidate-field="phone"]', '.applicant_phone', 'a[href^="tel:"]'],
    profileUrl: ['[data-candidate-field="profileUrl"]', 'link[rel="canonical"]'],
    currentTitle: ['[data-candidate-field="currentTitle"]', '.applicant_headline', '.current-status'],
    experienceSummary: ['[data-candidate-field="experienceSummary"]', '.applicant_experience', '.exp-summary'],
    skills: ['[data-candidate-field="skills"]', '.round_tabs_container .skill', '.skill-chip'],
    resumeLink: ['a[data-candidate-resume="true"]', '.resume_link', 'a[download]'],
  },
  {
    platform: 'unstop',
    hostPatterns: [/unstop\.com/i, /unstop-sandbox/i],
    fullName: ['[data-candidate-field="fullName"]', '.candidate-title', 'h1'],
    email: ['[data-candidate-field="email"]', 'a[href^="mailto:"]'],
    phone: ['[data-candidate-field="phone"]', 'a[href^="tel:"]'],
    profileUrl: ['[data-candidate-field="profileUrl"]', 'link[rel="canonical"]'],
    currentTitle: ['[data-candidate-field="currentTitle"]', '.candidate-headline', '.role-tag'],
    experienceSummary: ['[data-candidate-field="experienceSummary"]', '.exp-summary'],
    skills: ['[data-candidate-field="skills"]', '.skill-chip', '.tag-chip'],
    resumeLink: ['a[data-candidate-resume="true"]', '.resume-download-link', 'a[download]'],
  },
];

function cleanText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function readFirstMatchingText(doc: Document, selectors: string[]): string {
  for (const selector of selectors) {
    const el = doc.querySelector(selector);
    if (!el) continue;
    const tag = el.tagName?.toUpperCase() ?? '';
    const hrefAttr = el.getAttribute('href') ?? '';

    if (tag === 'A' && hrefAttr) {
      if (hrefAttr.startsWith('mailto:')) {
        const val = cleanText(hrefAttr.slice('mailto:'.length).split('?')[0]);
        if (val) return val;
      }
      if (hrefAttr.startsWith('tel:')) {
        const val = cleanText(hrefAttr.slice('tel:'.length));
        if (val) return val;
      }
    }
    if (tag === 'LINK' && el.getAttribute('rel') === 'canonical' && hrefAttr) {
      return cleanText(hrefAttr);
    }
    if ((tag === 'INPUT' || tag === 'TEXTAREA') && 'value' in el) {
      const val = cleanText((el as HTMLInputElement).value);
      if (val) return val;
    }
    const text = cleanText(el.textContent);
    if (text) return text;
  }
  return '';
}

function readSkills(doc: Document, selectors: string[]): string[] {
  const seen = new Set<string>();
  const collected: string[] = [];

  for (const selector of selectors) {
    const nodes = Array.from(doc.querySelectorAll(selector));
    if (nodes.length === 0) continue;

    for (const node of nodes) {
      const tag = node.tagName?.toUpperCase() ?? '';
      const text = cleanText(
        tag === 'INPUT' || tag === 'TEXTAREA'
          ? (node as HTMLInputElement).value
          : node.textContent
      );
      if (!text) continue;

      const parts = text.includes(',') ? text.split(',') : [text];
      for (const part of parts) {
        const clean = part.trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          collected.push(clean);
        }
      }
    }
    if (collected.length > 0) break;
  }

  return collected;
}

function readResumeLink(doc: Document, selectors: string[]): { url: string | null; fileName: string | null } {
  for (const selector of selectors) {
    const el = doc.querySelector(selector);
    if (!el || el.tagName?.toUpperCase() !== 'A') continue;
    const rawHref = el.getAttribute('href') || (el as HTMLAnchorElement).href || '';
    if (!rawHref) continue;
    if (/^(https?:|\/|data:application\/pdf|data:text\/plain)/i.test(rawHref)) {
      const fileName =
        el.getAttribute('data-resume-filename') ||
        el.getAttribute('download') ||
        cleanText(el.textContent) ||
        'candidate-resume.pdf';
      return { url: rawHref, fileName };
    }
  }
  return { url: null, fileName: null };
}

export function detectCandidatePlatform(
  url: string,
  doc?: Document
): CandidateSourcePlatform | null {
  const explicitAttr = doc
    ?.querySelector('[data-candidate-profile="true"]')
    ?.getAttribute('data-candidate-platform')
    ?.toLowerCase();

  if (explicitAttr) {
    const match = PLATFORM_EXTRACTORS.find(
      (p) => p.platform === explicitAttr || `${p.platform}-sandbox` === explicitAttr
    );
    if (match) return match.platform;
  }

  for (const profile of PLATFORM_EXTRACTORS) {
    if (profile.hostPatterns.some((re) => re.test(url))) {
      return profile.platform;
    }
  }
  return null;
}

export function isSupportedCandidateProfilePage(url: string, doc: Document): boolean {
  if (doc.querySelector('[data-candidate-profile="true"]')) {
    return true;
  }
  const platform = detectCandidatePlatform(url, doc);
  if (!platform) return false;
  return /\/(in|profile|candidate|applicant|resume|candidates|recruiter\/profile)/i.test(url);
}

export function extractCandidateFromDocument(
  doc: Document,
  pageUrl: string,
  overridePlatform?: CandidateSourcePlatform
): ExtractedCandidateDraft {
  const detected = overridePlatform ?? detectCandidatePlatform(pageUrl, doc) ?? 'naukri';
  const profile =
    PLATFORM_EXTRACTORS.find((p) => p.platform === detected) ?? PLATFORM_EXTRACTORS[0];

  const scopedRoot = doc.querySelector('[data-candidate-profile="true"]');
  const queryDoc: Document = scopedRoot
    ? ({
        querySelector: (sel: string) => scopedRoot.querySelector(sel),
        querySelectorAll: (sel: string) => scopedRoot.querySelectorAll(sel),
      } as unknown as Document)
    : doc;

  const fullName = readFirstMatchingText(queryDoc, profile.fullName);
  const email = readFirstMatchingText(queryDoc, profile.email);
  const phone = readFirstMatchingText(queryDoc, profile.phone);
  const rawProfileUrl = readFirstMatchingText(queryDoc, profile.profileUrl) || pageUrl;
  const currentTitle = readFirstMatchingText(queryDoc, profile.currentTitle);
  const experienceSummary = readFirstMatchingText(queryDoc, profile.experienceSummary);
  const skills = readSkills(queryDoc, profile.skills);
  const resume = readResumeLink(queryDoc, profile.resumeLink);

  const safeProfileUrl = /^https?:\/\//i.test(rawProfileUrl)
    ? rawProfileUrl
    : /^https?:\/\//i.test(pageUrl)
      ? pageUrl
      : '';

  const fieldValues: Record<string, boolean> = {
    fullName: Boolean(fullName),
    email: Boolean(email),
    phone: Boolean(phone),
    profileUrl: Boolean(safeProfileUrl),
    currentTitle: Boolean(currentTitle),
    experienceSummary: Boolean(experienceSummary),
    skills: skills.length > 0,
    resume: Boolean(resume.url),
  };

  const extractedFields = Object.entries(fieldValues)
    .filter(([, present]) => present)
    .map(([key]) => key);
  const missingFields = Object.entries(fieldValues)
    .filter(([, present]) => !present)
    .map(([key]) => key);

  return {
    fullName,
    email,
    phone,
    profileUrl: safeProfileUrl,
    currentTitle,
    experienceSummary,
    skills,
    sourcePlatform: profile.platform,
    resumeUrl: resume.url,
    resumeFileName: resume.fileName,
    extractedFields,
    missingFields,
    policyNote: profile.policyNote ?? null,
  };
}
