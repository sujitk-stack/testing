import type { BoardAdapterConfig, FieldMappingRule } from './types';

function createSandboxFieldMappings(options?: {
  includeBenefits?: boolean;
  includeQualifications?: boolean;
  includeRecruiterEmail?: boolean;
  titleLabel?: string;
}): FieldMappingRule[] {
  const rules: FieldMappingRule[] = [
    {
      atsField: 'title',
      boardFieldId: 'jobTitle',
      boardFieldLabel: options?.titleLabel ?? 'Job Title / Designation',
      selector: '#nb-job-title',
      type: 'text',
      required: true,
    },
    {
      atsField: 'companyName',
      boardFieldId: 'companyName',
      boardFieldLabel: 'Hiring Company Name',
      selector: '#nb-company-name',
      type: 'text',
      required: true,
    },
    {
      atsField: 'employmentType',
      boardFieldId: 'employmentType',
      boardFieldLabel: 'Employment Type',
      selector: '#nb-employment-type',
      type: 'select',
      required: true,
      optionMap: {
        'Full-time': 'full_time',
        'Part-time': 'part_time',
        Contract: 'contract',
        Internship: 'internship',
      },
    },
    {
      atsField: 'workMode',
      boardFieldId: 'workMode',
      boardFieldLabel: 'Work Mode',
      selector: '#nb-work-mode',
      type: 'select',
      required: true,
      optionMap: {
        Onsite: 'onsite',
        Hybrid: 'hybrid',
        Remote: 'remote',
      },
    },
    {
      atsField: 'location',
      boardFieldId: 'location',
      boardFieldLabel: 'Job Location (Typeahead)',
      selector: '#nb-location-typeahead',
      type: 'typeahead',
      required: true,
      typeaheadOptionSelector: '[data-location-option]',
    },
    {
      atsField: 'experienceRange',
      boardFieldId: 'experienceRange',
      boardFieldLabel: 'Experience Band',
      selector: '#nb-experience-band',
      type: 'select',
      required: true,
      transform: 'experience_range',
    },
    {
      atsField: 'salaryRange',
      boardFieldId: 'salaryRange',
      boardFieldLabel: 'Compensation Range',
      selector: '#nb-salary-range',
      type: 'text',
      required: true,
      transform: 'salary_formatted',
    },
    {
      atsField: 'skills',
      boardFieldId: 'skills',
      boardFieldLabel: 'Key Skills',
      selector: '#nb-skills-input',
      type: 'text',
      required: true,
      transform: 'join_comma',
    },
    {
      atsField: 'description',
      boardFieldId: 'jobDescription',
      boardFieldLabel: 'Role Overview (Rich Text)',
      selector: '#nb-description-editor',
      type: 'richtext',
      required: true,
      transform: 'html_paragraphs',
    },
    {
      atsField: 'responsibilities',
      boardFieldId: 'responsibilities',
      boardFieldLabel: 'Key Responsibilities',
      selector: '#nb-responsibilities',
      type: 'textarea',
      required: false,
      transform: 'join_bullets',
    },
    {
      atsField: 'applicationBaseUrl',
      boardFieldId: 'applicationUrl',
      boardFieldLabel: 'ATS Application URL (with Source Attribution)',
      selector: '#nb-application-url',
      type: 'text',
      required: true,
      transform: 'application_url_with_src',
    },
  ];

  if (options?.includeQualifications !== false) {
    rules.push({
      atsField: 'qualifications',
      boardFieldId: 'qualifications',
      boardFieldLabel: 'Qualifications & Education',
      selector: '#nb-qualifications',
      type: 'textarea',
      required: false,
      transform: 'join_bullets',
    });
  }

  if (options?.includeBenefits !== false) {
    rules.push({
      atsField: 'benefits',
      boardFieldId: 'benefits',
      boardFieldLabel: 'Perks & Benefits',
      selector: '#nb-benefits',
      type: 'textarea',
      required: false,
      transform: 'join_comma',
    });
  }

  if (options?.includeRecruiterEmail !== false) {
    rules.push({
      atsField: 'recruiterContact.email',
      boardFieldId: 'recruiterEmail',
      boardFieldLabel: 'Recruiter Contact Email',
      selector: '#nb-recruiter-email',
      type: 'text',
      required: false,
    });
  }

  return rules;
}

function buildSandboxBoardConfig(params: {
  boardId: string;
  displayName: string;
  shortName: string;
  version: string;
  description: string;
  statusLabel?: BoardAdapterConfig['statusLabel'];
  fieldOptions?: Parameters<typeof createSandboxFieldMappings>[0];
}): BoardAdapterConfig {
  return {
    boardId: params.boardId,
    displayName: params.displayName,
    shortName: params.shortName,
    version: params.version,
    enabled: true,
    isSandbox: true,
    statusLabel: params.statusLabel ?? 'Operational (Sandbox)',
    description: params.description,
    postUrl: `/mock-board/${params.boardId}`,
    allowedOrigins: ['http://localhost:3000', 'http://127.0.0.1:3000'],
    loginDetection: {
      unauthenticatedSelectors: ['[data-board-login-form="true"]', '#naukri-login-email'],
      authenticatedSelectors: ['[data-board-authenticated="true"]', '#naukri-post-job-form'],
      loginUrlPatterns: ['/login', 'signin'],
    },
    readinessDetection: {
      formRootSelector: '#naukri-post-job-form',
      requiredReadySelectors: ['#nb-job-title', '#nb-skills-input', '#nb-responsibilities'],
      timeoutMs: 6000,
    },
    fieldMappings: createSandboxFieldMappings(params.fieldOptions),
    successDetection: {
      confirmationSelector: '[data-board-published="true"]',
      publishedUrlSelector: '[data-published-job-url]',
      publishedUrlAttribute: 'data-published-job-url',
    },
    complianceNote:
      'Authorized controlled sandbox environment. Sign in first in Board Adapters, then queue posting; final Publish click remains manual.',
  };
}

export const BOARD_ADAPTERS: Record<string, BoardAdapterConfig> = {
  'naukri-sandbox': buildSandboxBoardConfig({
    boardId: 'naukri-sandbox',
    displayName: 'Naukri Employer Portal (Sandbox PoC)',
    shortName: 'Naukri',
    version: '1.2.0',
    statusLabel: 'Operational (PoC)',
    description:
      'Controlled Naukri-style employer posting portal supporting dynamic sections, typeahead location, rich-text description, and manual publish verification.',
  }),
  'indeed-sandbox': buildSandboxBoardConfig({
    boardId: 'indeed-sandbox',
    displayName: 'Indeed Employer (Sandbox)',
    shortName: 'Indeed',
    version: '1.0.0',
    description:
      'Controlled Indeed-style employer sandbox for testing login-first session verification, compensation formatting, and sequential multi-board publishing.',
    fieldOptions: { titleLabel: 'Job Title', includeRecruiterEmail: false },
  }),
  'linkedin-sandbox': buildSandboxBoardConfig({
    boardId: 'linkedin-sandbox',
    displayName: 'LinkedIn Jobs (Sandbox)',
    shortName: 'LinkedIn',
    version: '1.0.0',
    description:
      'Controlled LinkedIn-style recruiter sandbox for testing pre-authenticated sessions and manual review without touching live LinkedIn production.',
    fieldOptions: { titleLabel: 'Job Title', includeBenefits: false },
  }),
  'internshala-sandbox': buildSandboxBoardConfig({
    boardId: 'internshala-sandbox',
    displayName: 'Internshala Employer (Sandbox)',
    shortName: 'Internshala',
    version: '1.0.0',
    description:
      'Controlled Internshala-style sandbox supporting internships and early-career full-time requisitions with skills and stipend/CTC mapping.',
  }),
  'unstop-sandbox': buildSandboxBoardConfig({
    boardId: 'unstop-sandbox',
    displayName: 'Unstop Opportunities (Sandbox)',
    shortName: 'Unstop',
    version: '1.0.0',
    description:
      'Controlled Unstop-style campus and hiring challenge portal sandbox for testing multi-board queue execution.',
    fieldOptions: { includeQualifications: false },
  }),
  'hiremee-sandbox': buildSandboxBoardConfig({
    boardId: 'hiremee-sandbox',
    displayName: 'HireMee Corporate (Sandbox)',
    shortName: 'HireMee',
    version: '1.0.0',
    description:
      'Controlled HireMee-style corporate job posting sandbox with full skill, experience, and source-attributed ATS URL mapping.',
  }),

  // Live external production placeholders (kept disabled until official partner terms/API review)
  indeed: {
    boardId: 'indeed',
    displayName: 'Indeed Employer (Live)',
    shortName: 'Indeed Live',
    version: '0.0.0',
    enabled: false,
    isSandbox: false,
    statusLabel: 'Planned (Not Implemented)',
    description: 'Live external Indeed employer target disabled pending official partner API authorization.',
    postUrl: 'https://employers.indeed.com/p/post-job',
    allowedOrigins: [],
    loginDetection: { unauthenticatedSelectors: [], authenticatedSelectors: [], loginUrlPatterns: [] },
    readinessDetection: { formRootSelector: '', requiredReadySelectors: [], timeoutMs: 5000 },
    fieldMappings: [],
    successDetection: { confirmationSelector: '', publishedUrlSelector: '' },
    complianceNote: 'Disabled for live domain. Use Indeed Employer (Sandbox) for safe testing.',
  },
  linkedin: {
    boardId: 'linkedin',
    displayName: 'LinkedIn Jobs (Live)',
    shortName: 'LinkedIn Live',
    version: '0.0.0',
    enabled: false,
    isSandbox: false,
    statusLabel: 'Planned (Not Implemented)',
    description: 'Live LinkedIn production domain disabled; requires official partner API approval.',
    postUrl: 'https://www.linkedin.com/talent/post-a-job',
    allowedOrigins: [],
    loginDetection: { unauthenticatedSelectors: [], authenticatedSelectors: [], loginUrlPatterns: [] },
    readinessDetection: { formRootSelector: '', requiredReadySelectors: [], timeoutMs: 5000 },
    fieldMappings: [],
    successDetection: { confirmationSelector: '', publishedUrlSelector: '' },
    complianceNote: 'Disabled. LinkedIn terms prohibit unauthorized automation on live production pages.',
  },
};

export function getBoardAdapter(boardId: string): BoardAdapterConfig | undefined {
  return BOARD_ADAPTERS[boardId];
}

export function listBoardAdapters(): BoardAdapterConfig[] {
  return Object.values(BOARD_ADAPTERS);
}
