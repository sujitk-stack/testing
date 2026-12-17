import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { LocalJsonStore } from '../server/store';
import { issueExtensionToken, verifyExtensionToken } from '../server/tokenService';

describe('ATS Backend API, Token Security & Posting Status Updates', () => {
  let tmpDir: string;
  let baseUrl: string;
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'talonbridge-test-'));
    const store = new LocalJsonStore(path.join(tmpDir, 'store.json'));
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

  it('issues and verifies short-lived HMAC extension tokens and rejects tampering', () => {
    const { token } = issueExtensionToken({
      userEmail: 'recruiter@aetheris.example.com',
      tenantId: 'tenant-1',
      jobId: 'job-101',
      boardId: 'naukri-sandbox',
      runId: 'run-1',
      ttlSeconds: 120,
    });

    const verified = verifyExtensionToken(token);
    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.claims.jobId).toBe('job-101');
      expect(verified.claims.boardId).toBe('naukri-sandbox');
    }

    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(verifyExtensionToken(tampered).valid).toBe(false);
  });

  it('rejects launching posting for incomplete jobs or unimplemented boards', async () => {
    const missingRes = await fetch(`${baseUrl}/api/auth/extension-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'job-103', boardId: 'naukri-sandbox' }),
    });
    expect(missingRes.status).toBe(422);

    const disabledRes = await fetch(`${baseUrl}/api/auth/extension-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'job-101', boardId: 'linkedin' }),
    });
    expect(disabledRes.status).toBe(400);
  });

  it('updates posting status and telemetry with valid extension Bearer token and blocks unauthorized calls', async () => {
    const unauth = await fetch(`${baseUrl}/api/jobs/job-101/board-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'published' }),
    });
    expect(unauth.status).toBe(401);

    const tokenRes = await fetch(`${baseUrl}/api/auth/extension-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'job-101', boardId: 'naukri-sandbox' }),
    });
    expect(tokenRes.status).toBe(201);
    const { token, run } = (await tokenRes.json()) as { token: string; run: { runId: string } };

    // Reject javascript: URL injection
    const badUrlRes = await fetch(`${baseUrl}/api/jobs/job-101/board-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        runId: run.runId,
        boardId: 'naukri-sandbox',
        status: 'published',
        publishedUrl: 'javascript:alert(1)',
      }),
    });
    expect(badUrlRes.status).toBe(400);

    // Accept valid published status + safe URL
    const okRes = await fetch(`${baseUrl}/api/jobs/job-101/board-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        runId: run.runId,
        boardId: 'naukri-sandbox',
        status: 'published',
        filledFields: ['jobTitle', 'location'],
        publishedUrl: '/mock-board/naukri?publishedJobId=NAUKRI-123456',
      }),
    });
    expect(okRes.status).toBe(200);
    const updated = (await okRes.json()) as { run: { status: string; publishedUrl: string } };
    expect(updated.run.status).toBe('published');
    expect(updated.run.publishedUrl).toBe('/mock-board/naukri?publishedJobId=NAUKRI-123456');

    const telemetryRes = await fetch(`${baseUrl}/api/telemetry/fill-run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        runId: run.runId,
        boardId: 'naukri-sandbox',
        adapterVersion: '1.2.0',
        totalFields: 14,
        filledCount: 14,
        failedFields: [],
        durationMs: 85,
      }),
    });
    expect(telemetryRes.status).toBe(201);
  });

  it('tracks non-sensitive per-board login session readiness and rejects credential storage', async () => {
    const initialRes = await fetch(`${baseUrl}/api/board-sessions`);
    expect(initialRes.status).toBe(200);
    const initialData = (await initialRes.json()) as {
      sessions: Record<string, { isAuthenticated: boolean }>;
    };
    expect(initialData.sessions['linkedin-sandbox'].isAuthenticated).toBe(false);

    // Reject accidental password storage
    const rejected = await fetch(`${baseUrl}/api/board-sessions/linkedin-sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isAuthenticated: true, password: 'secret-password' }),
    });
    expect(rejected.status).toBe(400);

    // Accept non-sensitive session verification
    const updated = await fetch(`${baseUrl}/api/board-sessions/linkedin-sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isAuthenticated: true,
        accountLabel: 'recruiter@aetheris.example.com',
      }),
    });
    expect(updated.status).toBe(200);
    const saved = (await updated.json()) as {
      session: { isAuthenticated: boolean; verifiedAt: string | null };
    };
    expect(saved.session.isAuthenticated).toBe(true);
    expect(saved.session.verifiedAt).toBeTruthy();

    // Reject nested credential keys recursively
    const nestedRejected = await fetch(`${baseUrl}/api/board-sessions/linkedin-sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isAuthenticated: true, metadata: { sessionCookie: 'raw-cookie' } }),
    });
    expect(nestedRejected.status).toBe(400);
  });

  it('returns clean JSON 400 on malformed JSON and validates PATCH job updates strictly', async () => {
    const malformed = await fetch(`${baseUrl}/api/auth/extension-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad-json',
    });
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get('content-type')).toContain('application/json');
    const malformedBody = (await malformed.json()) as { error?: string };
    expect(malformedBody.error).toBeTruthy();

    const emptyTitle = await fetch(`${baseUrl}/api/jobs/job-101`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '   ' }),
    });
    expect(emptyTitle.status).toBe(400);

    const invertedSalary = await fetch(`${baseUrl}/api/jobs/job-101`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ salaryRange: { min: 500000, max: 100000 } }),
    });
    expect(invertedSalary.status).toBe(400);

    const badWorkMode = await fetch(`${baseUrl}/api/jobs/job-101`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workMode: 'Mars' }),
    });
    expect(badWorkMode.status).toBe(400);
  });

  it('prevents accidental duplicate active runs and enforces runId token scope and published immutability', async () => {
    const first = await fetch(`${baseUrl}/api/auth/extension-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'job-101', boardId: 'indeed-sandbox' }),
    });
    expect(first.status).toBe(201);
    const firstData = (await first.json()) as { token: string; run: { runId: string } };

    // Second launch for same (jobId, boardId) while active returns 409 Conflict
    const dup = await fetch(`${baseUrl}/api/auth/extension-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'job-101', boardId: 'indeed-sandbox' }),
    });
    expect(dup.status).toBe(409);
    const dupBody = (await dup.json()) as { existingRun?: { runId: string } };
    expect(dupBody.existingRun?.runId).toBe(firstData.run.runId);

    // Explicit override succeeds
    const override = await fetch(`${baseUrl}/api/auth/extension-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: 'job-101', boardId: 'indeed-sandbox', allowDuplicate: true }),
    });
    expect(override.status).toBe(201);
    const overrideData = (await override.json()) as { token: string; run: { runId: string } };
    expect(overrideData.run.runId).not.toBe(firstData.run.runId);

    // Cross-runId status mutation and telemetry injection blocked with 403
    const crossRunStatus = await fetch(`${baseUrl}/api/jobs/job-101/board-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firstData.token}`,
      },
      body: JSON.stringify({
        runId: overrideData.run.runId,
        boardId: 'indeed-sandbox',
        status: 'ready_for_review',
      }),
    });
    expect(crossRunStatus.status).toBe(403);

    const crossRunTelemetry = await fetch(`${baseUrl}/api/telemetry/fill-run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firstData.token}`,
      },
      body: JSON.stringify({
        runId: overrideData.run.runId,
        boardId: 'indeed-sandbox',
        totalFields: 10,
        filledCount: 10,
      }),
    });
    expect(crossRunTelemetry.status).toBe(403);

    // Publish first run, then block reverting published -> failed
    const publishRes = await fetch(`${baseUrl}/api/jobs/job-101/board-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firstData.token}`,
      },
      body: JSON.stringify({
        runId: firstData.run.runId,
        boardId: 'indeed-sandbox',
        status: 'published',
        publishedUrl: '/mock-board/indeed-sandbox?publishedJobId=INDEED-555111',
      }),
    });
    expect(publishRes.status).toBe(200);

    const revertRes = await fetch(`${baseUrl}/api/jobs/job-101/board-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firstData.token}`,
      },
      body: JSON.stringify({
        runId: firstData.run.runId,
        boardId: 'indeed-sandbox',
        status: 'failed',
      }),
    });
    expect(revertRes.status).toBe(409);
  });
});

