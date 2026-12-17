import type { CandidateSourcePlatform, JobRequisition, ResumeUploadPayload } from './types';

export interface ParsedApplicationEmail {
  senderEmail: string;
  subject: string;
  fullName: string;
  email: string;
  phone: string;
  profileUrl: string;
  currentTitle: string;
  experienceSummary: string;
  skills: string[];
  sourcePlatform: CandidateSourcePlatform;
  matchedJobId: string | null;
  matchedJobTitle: string | null;
  matchReason: string | null;
  attachment: ResumeUploadPayload | null;
}

const KNOWN_SKILL_KEYWORDS = [
  'TypeScript',
  'JavaScript',
  'React',
  'Angular',
  'Node.js',
  'Python',
  'PostgreSQL',
  'SQL',
  'Kafka',
  'Spark',
  'Snowflake',
  'Figma',
  'REST APIs',
  'GraphQL',
  'Docker',
  'Kubernetes',
  'AWS',
  'Java',
];

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function parseRawEml(rawEmail: string): {
  from: string;
  subject: string;
  body: string;
  attachment: ResumeUploadPayload | null;
} {
  const normalized = rawEmail.replace(/\r\n/g, '\n');
  const splitIdx = normalized.indexOf('\n\n');
  const headerBlock = splitIdx >= 0 ? normalized.slice(0, splitIdx) : '';
  const bodyBlock = splitIdx >= 0 ? normalized.slice(splitIdx + 2) : normalized;

  const fromMatch = headerBlock.match(/^From:\s*(.+)$/im);
  const subjectMatch = headerBlock.match(/^Subject:\s*(.+)$/im);
  const boundaryMatch = headerBlock.match(/boundary="?([^"\s;]+)"?/i);

  let textBody = bodyBlock;
  let attachment: ResumeUploadPayload | null = null;

  if (boundaryMatch?.[1]) {
    const boundary = boundaryMatch[1];
    const parts = bodyBlock.split(`--${boundary}`);
    const collectedText: string[] = [];

    for (const part of parts) {
      if (!part.trim() || part.trim() === '--') continue;
      const partSplit = part.indexOf('\n\n');
      if (partSplit < 0) continue;
      const partHeaders = part.slice(0, partSplit);
      const partContent = part.slice(partSplit + 2).trim();

      const fileNameMatch =
        partHeaders.match(/filename="?([^"\n;]+)"?/i) ||
        partHeaders.match(/name="?([^"\n;]+)"?/i);
      const contentTypeMatch = partHeaders.match(/^Content-Type:\s*([^;\n]+)/im);
      const transferEncodingMatch = partHeaders.match(/^Content-Transfer-Encoding:\s*([^\n]+)/im);

      const mimeType = (contentTypeMatch?.[1] ?? 'text/plain').trim().toLowerCase();
      const isAttachment =
        /Content-Disposition:\s*attachment/i.test(partHeaders) ||
        Boolean(fileNameMatch && !mimeType.startsWith('text/'));

      if (isAttachment && fileNameMatch?.[1] && !attachment) {
        const encoding = (transferEncodingMatch?.[1] ?? '').trim().toLowerCase();
        const rawBase64 =
          encoding === 'base64'
            ? partContent.replace(/\s+/g, '')
            : Buffer.from(partContent, 'utf8').toString('base64');
        attachment = {
          fileName: fileNameMatch[1].trim(),
          mimeType,
          contentBase64: rawBase64,
        };
      } else if (mimeType.includes('text/plain')) {
        collectedText.push(partContent);
      } else if (mimeType.includes('text/html')) {
        collectedText.push(stripHtmlTags(partContent));
      }
    }

    if (collectedText.length > 0) {
      textBody = collectedText.join('\n');
    }
  } else if (/<html|<body|<p>/i.test(bodyBlock)) {
    textBody = stripHtmlTags(bodyBlock);
  }

  return {
    from: fromMatch?.[1]?.trim() ?? '',
    subject: subjectMatch?.[1]?.trim() ?? '',
    body: textBody.trim(),
    attachment,
  };
}

function extractLabeledValue(text: string, labels: string[]): string {
  for (const label of labels) {
    const re = new RegExp(`^\\s*${label}\\s*[:\\-]\\s*(.+)$`, 'im');
    const match = text.match(re);
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  return '';
}

function extractEmailAddress(text: string): string {
  const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0].toLowerCase() : '';
}

function detectSourceBoard(from: string, subject: string, body: string): CandidateSourcePlatform {
  const combined = `${from} ${subject} ${body}`.toLowerCase();
  if (combined.includes('naukri')) return 'naukri';
  if (combined.includes('linkedin')) return 'linkedin';
  if (combined.includes('indeed')) return 'indeed';
  if (combined.includes('internshala')) return 'internshala';
  if (combined.includes('unstop')) return 'unstop';
  return 'email';
}

export function matchJobForEmail(
  subject: string,
  body: string,
  jobs: JobRequisition[]
): { job: JobRequisition | null; reason: string | null } {
  const combined = `${subject}\n${body}`.toLowerCase();

  // 1. Exact job code match (e.g., REQ-2026-014)
  for (const job of jobs) {
    if (job.code && combined.includes(job.code.toLowerCase())) {
      return { job, reason: `Matched requisition code ${job.code}` };
    }
  }

  // 2. Job ID match
  for (const job of jobs) {
    if (combined.includes(job.id.toLowerCase())) {
      return { job, reason: `Matched job ID ${job.id}` };
    }
  }

  // 3. Full title or distinctive title match
  for (const job of jobs) {
    const baseTitle = job.title.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
    if (combined.includes(job.title.toLowerCase())) {
      return { job, reason: `Matched exact job title "${job.title}"` };
    }
    if (baseTitle.length >= 8 && combined.includes(baseTitle)) {
      return { job, reason: `Matched role title "${baseTitle}"` };
    }
  }

  return { job: null, reason: null };
}

export function parseApplicationEmail(
  input: {
    rawEmail?: string;
    from?: string;
    subject?: string;
    textBody?: string;
    htmlBody?: string;
    attachment?: ResumeUploadPayload | null;
  },
  jobs: JobRequisition[]
): ParsedApplicationEmail {
  const eml = input.rawEmail?.trim() ? parseRawEml(input.rawEmail) : null;

  const from = (input.from ?? eml?.from ?? '').trim();
  const subject = (input.subject ?? eml?.subject ?? '').trim();
  const body = (
    input.textBody ||
    (input.htmlBody ? stripHtmlTags(input.htmlBody) : '') ||
    eml?.body ||
    ''
  ).trim();
  const combined = `${subject}\n${body}`;

  const labeledName = extractLabeledValue(body, ['Candidate Name', 'Applicant Name', 'Full Name', 'Name']);
  const nameFromSender = from.includes('<') ? from.split('<')[0].replace(/["']/g, '').trim() : '';
  const nameFromSubject =
    subject.match(/(?:Application(?:\s+from)?|Candidate)\s*[:\-]\s*([A-Za-z][A-Za-z .'-]{2,50})/i)?.[1]?.trim() ??
    '';

  const fullName =
    labeledName ||
    nameFromSubject ||
    (nameFromSender && !/naukri|linkedin|indeed|internshala|unstop|no-?reply/i.test(nameFromSender)
      ? nameFromSender
      : '');

  const labeledEmail = extractLabeledValue(body, ['Candidate Email', 'Applicant Email', 'Email']);
  const senderEmailAddr = extractEmailAddress(from);
  const bodyEmail = extractEmailAddress(body);
  const isAutomatedSender = /no-?reply|notifications?|alerts?|jobs@/i.test(senderEmailAddr);
  const email =
    extractEmailAddress(labeledEmail) ||
    bodyEmail ||
    (!isAutomatedSender ? senderEmailAddr : '');

  const labeledPhone = extractLabeledValue(body, ['Phone', 'Mobile', 'Contact Number', 'Tel']);
  const phoneRegexMatch = body.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,6}/);
  const phone = labeledPhone || (phoneRegexMatch ? phoneRegexMatch[0].trim() : '');

  const labeledProfileUrl = extractLabeledValue(body, ['Profile URL', 'LinkedIn', 'Profile']);
  const urlMatch = combined.match(/https?:\/\/[^\s<>()"]+/i);
  const profileUrl = /^https?:\/\//i.test(labeledProfileUrl)
    ? labeledProfileUrl
    : urlMatch
      ? urlMatch[0].replace(/[.,;)]+$/, '')
      : '';

  const currentTitle = extractLabeledValue(body, [
    'Current Role',
    'Current Title',
    'Designation',
    'Role',
  ]);
  const experienceSummary = extractLabeledValue(body, [
    'Experience',
    'Total Experience',
    'Work Experience',
  ]);

  const skillsLine = extractLabeledValue(body, ['Skills', 'Key Skills', 'Tech Stack']);
  const skills = skillsLine
    ? skillsLine
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : KNOWN_SKILL_KEYWORDS.filter((kw) => new RegExp(`\\b${kw.replace('.', '\\.')}\\b`, 'i').test(body));

  const matched = matchJobForEmail(subject, body, jobs);
  const sourcePlatform = detectSourceBoard(from, subject, body);

  return {
    senderEmail: senderEmailAddr || from || 'unknown@inbound.local',
    subject: subject || 'Inbound Candidate Application',
    fullName,
    email,
    phone,
    profileUrl,
    currentTitle,
    experienceSummary,
    skills,
    sourcePlatform,
    matchedJobId: matched.job?.id ?? null,
    matchedJobTitle: matched.job?.title ?? null,
    matchReason: matched.reason,
    attachment: input.attachment ?? eml?.attachment ?? null,
  };
}
