import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { LocalJsonStore } from '../server/store';
import { issueExtensionToken } from '../server/tokenService';
import {
  detectCandidateDuplicate,
  normalizeEmail,
  normalizePhone,
  normalizeProfileUrl,
} from '../src/shared/candidateDuplicate';
import { parseApplicationEmail } from '../src/shared/emailParser';
import type { CandidateRecord, JobRequisition } from '../src/shared/types';

describe('Candidate Pulling Integration (Capture, Duplicates, Resume, Email Import)', () => {
  let tmpDir: string;
  let baseUrl: string;
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;
  let jobs: JobRequisition[];

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiqod-candidate-test-'));
    const store = new LocalJsonStore(path.join(tmpDir, 'store.json'));
    jobs = await store.listJobs();
    const app = createApp(store);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('normalizes identifiers and detects exact matches vs conflicts accurately', () => {
    expect(normalizeEmail(' Priya.Nair@Example.com ')).toBe('priya.nair@example.com');
    expect(normalizePhone('+91 (98765)-43210')).toBe('9876543210');
    expect(normalizeProfileUrl('https://www.linkedin.com/in/priya-nair/?trk=public')).toBe(
      'linkedin.com/in/priya-nair'
    );

    const existing: CandidateRecord[] = [
      {
        id: 'cand-1',
        fullName: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+91-9876543210',
        profileUrl: 'https://www.naukri.com/profile/priya',
        currentTitle: 'Senior Engineer',
        experienceSummary: '6 Years',
        skills: ['TypeScript'],
        sourcePlatform: 'naukri',
        resume: null,
        applications: [],
        notes: [],
        createdAt: '2026-12-10T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
    ];

    const exact = detectCandidateDuplicate(
      { fullName: 'Priya Nair', email: 'PRIYA.NAIR@example.com', phone: '9876543210' },
      existing
    );
    expect(exact.status).toBe('exact_match');

    const conflict = detectCandidateDuplicate(
      { fullName: 'Priya Nair', email: 'priya.nair@example.com', phone: '+91-9999900011' },
      existing
    );
    expect(conflict.status).toBe('conflict');
    expect(conflict.reason).toContain('phone differs');
  });

  it('enforces scoped capture Bearer tokens and validates capture payloads & resume confinement', async () => {
    // Reject missing auth
    const unauth = await fetch(`${baseUrl}/api/candidates/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Test Candidate', jobId: 'job-101' }),
    });
    expect(unauth.status).toBe(401);

    // Reject job_posting token used on capture route
    const postingToken = issueExtensionToken({
      userEmail: 'recruiter@aetheris.example.com',
      tenantId: 'tenant-1',
      jobId: 'job-101',
      boardId: 'naukri-sandbox',
      runId: 'run-1',
    }).token;
    const wrongScope = await fetch(`${baseUrl}/api/candidates/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${postingToken}`,
      },
      body: JSON.stringify({ fullName: 'Test Candidate', jobId: 'job-101' }),
    });
    expect(wrongScope.status).toBe(403);

    // Issue legitimate capture token
    const tokenRes = await fetch(`${baseUrl}/api/auth/capture-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(tokenRes.status).toBe(201);
    const { token: captureToken } = (await tokenRes.json()) as { token: string };

    // Capture token cannot post job status
    const crossRoute = await fetch(`${baseUrl}/api/jobs/job-101/board-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${captureToken}`,
      },
      body: JSON.stringify({ status: 'published' }),
    });
    expect(crossRoute.status).toBe(403);

    // Reject javascript: URL & disallowed resume extension
    const badUrl = await fetch(`${baseUrl}/api/candidates/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${captureToken}`,
      },
      body: JSON.stringify({
        fullName: 'Bad Url',
        profileUrl: 'javascript:alert(1)',
        jobId: 'job-101',
      }),
    });
    expect(badUrl.status).toBe(400);

    const badResume = await fetch(`${baseUrl}/api/candidates/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${captureToken}`,
      },
      body: JSON.stringify({
        fullName: 'Bad Resume',
        jobId: 'job-101',
        resume: {
          fileName: '../../evil.exe',
          mimeType: 'application/x-msdownload',
          contentBase64: Buffer.from('binary').toString('base64'),
        },
      }),
    });
    expect(badResume.status).toBe(400);

    // Valid capture with TXT/PDF resume upload
    const resumeContent = 'Priya Nair Resume Content';
    const captureRes = await fetch(`${baseUrl}/candidates/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${captureToken}`,
      },
      body: JSON.stringify({
        fullName: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+91-9876543210',
        profileUrl: 'https://www.naukri.com/profile/priya-nair',
        currentTitle: 'Senior Backend Engineer',
        experienceSummary: '6 Years',
        skills: ['TypeScript', 'Node.js'],
        sourcePlatform: 'naukri',
        jobId: 'job-101',
        stage: 'Screening',
        resume: {
          fileName: 'Priya_Resume.txt',
          mimeType: 'text/plain',
          contentBase64: Buffer.from(resumeContent).toString('base64'),
        },
      }),
    });
    expect(captureRes.status).toBe(201);
    const created = (await captureRes.json()) as {
      action: string;
      candidate: CandidateRecord;
    };
    expect(created.action).toBe('created');
    expect(created.candidate.applications[0].stage).toBe('Screening');
    expect(created.candidate.resume?.fileName).toBe('Priya_Resume.txt');

    // Download stored resume cleanly
    const downloadRes = await fetch(
      `${baseUrl}/api/candidates/${created.candidate.id}/resume`
    );
    expect(downloadRes.status).toBe(200);
    expect(await downloadRes.text()).toBe(resumeContent);

    // Unambiguous duplicate capture merges into existing candidate & adds second job link
    const mergeRes = await fetch(`${baseUrl}/api/candidates/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${captureToken}`,
      },
      body: JSON.stringify({
        fullName: 'Priya Nair',
        email: 'priya.nair@example.com',
        skills: ['PostgreSQL'],
        sourcePlatform: 'indeed',
        jobId: 'job-102',
        stage: 'Applied',
      }),
    });
    expect(mergeRes.status).toBe(200);
    const merged = (await mergeRes.json()) as { action: string; candidate: CandidateRecord };
    expect(merged.action).toBe('updated');
    expect(merged.candidate.id).toBe(created.candidate.id);
    expect(merged.candidate.skills).toContain('PostgreSQL');
    expect(merged.candidate.applications.length).toBe(2);

    // Conflicting phone returns 409 Conflict requiring explicit resolution
    const conflictRes = await fetch(`${baseUrl}/api/candidates/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${captureToken}`,
      },
      body: JSON.stringify({
        fullName: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+91-9999900011',
        sourcePlatform: 'linkedin',
        jobId: 'job-101',
        stage: 'Interview',
      }),
    });
    expect(conflictRes.status).toBe(409);

    // Stage update via PATCH updates pipeline and appends audit log
    const stageRes = await fetch(`${baseUrl}/api/candidates/${created.candidate.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'job-101', stage: 'Interview' }),
    });
    expect(stageRes.status).toBe(200);
    const patched = (await stageRes.json()) as { candidate: CandidateRecord };
    expect(patched.candidate.applications.find((a) => a.jobId === 'job-101')?.stage).toBe(
      'Interview'
    );
    expect(patched.candidate.notes[0].action).toBe('stage_changed');
  });

  it('parses inbound application emails, matches jobs, stores attachments, and flags duplicates', async () => {
    const rawEml = [
      'From: Naukri Alerts <notifications@naukri.com>',
      'Subject: Application for REQ-2026-014 Senior Full-Stack Engineer',
      'Content-Type: multipart/mixed; boundary="BOUNDARY123"',
      '',
      '--BOUNDARY123',
      'Content-Type: text/plain; charset="utf-8"',
      '',
      'Candidate Name: Kavya Srinivasan',
      'Candidate Email: kavya.s@example.com',
      'Phone: +91-9845011223',
      'Experience: 5 Years',
      'Skills: TypeScript, React, Node.js',
      '',
      '--BOUNDARY123',
      'Content-Type: text/plain; name="Kavya_CV.txt"',
      'Content-Disposition: attachment; filename="Kavya_CV.txt"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('Kavya CV Text').toString('base64'),
      '--BOUNDARY123--',
    ].join('\n');

    const parsed = parseApplicationEmail({ rawEmail: rawEml }, jobs);
    expect(parsed.matchedJobId).toBe('job-101');
    expect(parsed.fullName).toBe('Kavya Srinivasan');
    expect(parsed.attachment?.fileName).toBe('Kavya_CV.txt');

    const importRes = await fetch(`${baseUrl}/api/candidates/import-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawEmail: rawEml, stage: 'Applied' }),
    });
    expect(importRes.status).toBe(201);
    const imported = (await importRes.json()) as {
      action: string;
      candidate: CandidateRecord;
    };
    expect(imported.action).toBe('created');
    expect(imported.candidate.resume?.fileName).toBe('Kavya_CV.txt');

    const listRes = await fetch(`${baseUrl}/api/candidates?jobId=job-101`);
    const listData = (await listRes.json()) as { candidates: CandidateRecord[] };
    expect(listData.candidates.some((c) => c.email === 'kavya.s@example.com')).toBe(true);

    const logsRes = await fetch(`${baseUrl}/api/candidates/email-imports`);
    const logsData = (await logsRes.json()) as { logs: Array<{ outcome: string }> };
    expect(logsData.logs.length).toBeGreaterThanOrEqual(1);
    expect(logsData.logs[0].outcome).toBe('created');
  });
});
