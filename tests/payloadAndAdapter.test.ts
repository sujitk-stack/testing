import { describe, expect, it } from 'vitest';
import { getBoardAdapter, listBoardAdapters } from '../src/shared/adapters';
import { buildBoardPayload, buildSourceAttributedUrl } from '../src/shared/payloadMapper';
import type { JobRequisition } from '../src/shared/types';

const SAMPLE_JOB: JobRequisition = {
  id: 'job-test-1',
  code: 'REQ-TEST-1',
  title: 'Principal Systems Engineer',
  companyName: 'Aetheris Cloud Systems',
  department: 'Infrastructure',
  employmentType: 'Full-time',
  workMode: 'Hybrid',
  location: 'Bengaluru, Karnataka',
  salaryRange: { min: 3000000, max: 4500000, currency: 'INR', period: 'Annual' },
  experienceRange: { minYears: 5, maxYears: 8 },
  skills: ['TypeScript', 'Node.js', 'PostgreSQL'],
  qualifications: ['B.Tech CS or equivalent'],
  responsibilities: ['Design resilient distributed APIs'],
  benefits: ['Health Cover', 'Flexible Hours'],
  description: 'Paragraph one.\n\nParagraph two <script>alert(1)</script>.',
  applicationBaseUrl: 'https://careers.aetheris.example.com/jobs/1',
  recruiterContact: { name: 'Ananya', email: 'ananya@aetheris.example.com' },
  status: 'Open',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('Board Adapter Configuration & Payload Mapping', () => {
  it('exposes 6 controlled sandbox adapters as operational and marks live production placeholders disabled', () => {
    const adapters = listBoardAdapters();
    const naukri = getBoardAdapter('naukri-sandbox');
    const linkedinSandbox = getBoardAdapter('linkedin-sandbox');
    const indeedSandbox = getBoardAdapter('indeed-sandbox');
    const linkedinLive = getBoardAdapter('linkedin');

    expect(adapters.length).toBeGreaterThanOrEqual(8);
    expect(naukri?.enabled).toBe(true);
    expect(linkedinSandbox?.enabled).toBe(true);
    expect(indeedSandbox?.enabled).toBe(true);
    expect(naukri?.fieldMappings.length).toBeGreaterThan(8);
    expect(linkedinLive?.enabled).toBe(false);

    const indeedPayload = buildBoardPayload(SAMPLE_JOB, indeedSandbox!);
    expect(indeedPayload.isValidForLaunch).toBe(true);
    expect(indeedPayload.applicationUrl).toBe(
      'https://careers.aetheris.example.com/jobs/1?src=indeed-sandbox'
    );
  });

  it('appends source attribution (?src=board) cleanly to application URL', () => {
    expect(buildSourceAttributedUrl('https://careers.example.com/jobs/123', 'naukri')).toBe(
      'https://careers.example.com/jobs/123?src=naukri'
    );
    expect(buildSourceAttributedUrl('https://careers.example.com/jobs/123?ref=portal', 'naukri')).toBe(
      'https://careers.example.com/jobs/123?ref=portal&src=naukri'
    );
  });

  it('maps fields, sanitizes script tags, and validates complete job payloads', () => {
    const adapter = getBoardAdapter('naukri-sandbox')!;
    const payload = buildBoardPayload(SAMPLE_JOB, adapter);

    expect(payload.isValidForLaunch).toBe(true);
    expect(payload.missingRequiredFields).toHaveLength(0);
    expect(payload.mappedValues.jobTitle).toBe('Principal Systems Engineer');
    expect(payload.mappedValues.employmentType).toBe('full_time');
    expect(payload.mappedValues.workMode).toBe('hybrid');
    expect(payload.mappedValues.experienceRange).toBe('5-8');
    expect(payload.mappedValues.applicationUrl).toBe(
      'https://careers.aetheris.example.com/jobs/1?src=naukri-sandbox'
    );
    expect(payload.mappedValues.jobDescription).not.toContain('<script>');
    expect(payload.mappedValues.jobDescription).toContain('<p>Paragraph one.</p>');
  });

  it('reports missing required fields instead of fabricating values', () => {
    const adapter = getBoardAdapter('naukri-sandbox')!;
    const incompleteJob: JobRequisition = {
      ...SAMPLE_JOB,
      location: '',
      salaryRange: null,
    };
    const payload = buildBoardPayload(incompleteJob, adapter);

    expect(payload.isValidForLaunch).toBe(false);
    const missingIds = payload.missingRequiredFields.map((m) => m.boardFieldId);
    expect(missingIds).toContain('location');
    expect(missingIds).toContain('salaryRange');
  });
});
