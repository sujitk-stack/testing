// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardAdapter } from '../src/shared/adapters';
import {
  detectLoginState,
  detectPublishSuccess,
  fillFormWithAdapter,
  isProtectedSubmitControl,
  waitForFormReady,
} from '../src/shared/formFiller';

describe('Form Filler Engine, Login Detection & Publish Guardrails', () => {
  const adapter = getBoardAdapter('naukri-sandbox')!;

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('detects unauthenticated login screen vs authenticated posting form', () => {
    document.body.innerHTML = `<div data-board-login-form="true"><input id="naukri-login-email" /></div>`;
    expect(detectLoginState(document, 'http://localhost:3000/mock-board/naukri', adapter)).toBe(
      'unauthenticated'
    );

    document.body.innerHTML = `<form id="naukri-post-job-form" data-board-authenticated="true"></form>`;
    expect(detectLoginState(document, 'http://localhost:3000/mock-board/naukri', adapter)).toBe(
      'authenticated'
    );
  });

  it('waits via MutationObserver until dynamically rendered fields appear', async () => {
    document.body.innerHTML = `<form id="naukri-post-job-form"><input id="nb-job-title" /></form>`;

    setTimeout(() => {
      const form = document.getElementById('naukri-post-job-form')!;
      const skills = document.createElement('input');
      skills.id = 'nb-skills-input';
      const resp = document.createElement('textarea');
      resp.id = 'nb-responsibilities';
      form.appendChild(skills);
      form.appendChild(resp);
    }, 30);

    const ready = await waitForFormReady(document, adapter, 1000);
    expect(ready).toBe(true);
  });

  it('fills inputs, selects, typeahead suggestions, and rich text without clicking Publish', async () => {
    document.body.innerHTML = `
      <form id="naukri-post-job-form" data-board-authenticated="true">
        <input id="nb-job-title" type="text" />
        <input id="nb-company-name" type="text" />
        <select id="nb-employment-type"><option value=""></option><option value="full_time">Full-time</option></select>
        <select id="nb-work-mode"><option value=""></option><option value="hybrid">Hybrid</option></select>
        <input id="nb-location-typeahead" type="text" />
        <ul id="suggestions"></ul>
        <select id="nb-experience-band"><option value=""></option><option value="5-8">5-8</option></select>
        <input id="nb-salary-range" type="text" />
        <input id="nb-skills-input" type="text" />
        <div id="nb-description-editor" contenteditable="true"></div>
        <textarea id="nb-responsibilities"></textarea>
        <textarea id="nb-qualifications"></textarea>
        <textarea id="nb-benefits"></textarea>
        <input id="nb-application-url" type="text" />
        <input id="nb-recruiter-email" type="text" />
        <button id="nb-publish-btn" type="button" data-action="publish">Publish Job</button>
      </form>
    `;

    const publishBtn = document.getElementById('nb-publish-btn')!;
    const publishClickSpy = vi.fn();
    publishBtn.addEventListener('click', publishClickSpy);
    expect(isProtectedSubmitControl(publishBtn)).toBe(true);

    const locationInput = document.getElementById('nb-location-typeahead') as HTMLInputElement;
    locationInput.addEventListener('input', () => {
      const list = document.getElementById('suggestions')!;
      list.innerHTML = `<li role="option" data-location-option="Bengaluru, Karnataka">Bengaluru, Karnataka</li>`;
      list.firstElementChild?.addEventListener('click', () => {
        locationInput.value = 'Bengaluru, Karnataka';
        locationInput.setAttribute('data-selected', 'true');
      });
    });

    const result = await fillFormWithAdapter(document, adapter, {
      jobTitle: 'Senior Engineer',
      companyName: 'Aetheris',
      employmentType: 'full_time',
      workMode: 'hybrid',
      location: 'Bengaluru, Karnataka',
      experienceRange: '5-8',
      salaryRange: 'INR 30,00,000 – 40,00,000 / Annual',
      skills: 'TypeScript, Node.js',
      jobDescription: '<p>Build resilient ATS integrations.</p>',
      responsibilities: '• Ship reliable APIs',
      qualifications: '• B.Tech CS',
      benefits: 'Health Cover',
      applicationUrl: 'https://careers.aetheris.example.com/jobs/1?src=naukri-sandbox',
      recruiterEmail: 'ananya@aetheris.example.com',
    });

    expect(result.filledFields).toHaveLength(14);
    expect(result.unfilledFields).toHaveLength(0);
    expect(publishClickSpy).not.toHaveBeenCalled();
    expect((document.getElementById('nb-job-title') as HTMLInputElement).value).toBe('Senior Engineer');
    expect(document.getElementById('nb-job-title')?.getAttribute('data-ats-filled')).toBe('true');
    expect(locationInput.getAttribute('data-selected')).toBe('true');
    expect(document.getElementById('nb-description-editor')?.textContent).toContain(
      'Build resilient ATS integrations.'
    );
  });

  it('reports unfilled fields cleanly when a required selector or typeahead match is missing', async () => {
    document.body.innerHTML = `
      <form id="naukri-post-job-form" data-board-authenticated="true">
        <input id="nb-job-title" type="text" />
      </form>
    `;

    const result = await fillFormWithAdapter(document, adapter, {
      jobTitle: 'Senior Engineer',
      companyName: 'Aetheris',
    });

    expect(result.filledFields).toContain('jobTitle');
    expect(result.requiresManualAction).toBe(true);
    expect(result.unfilledFields.some((f) => f.boardFieldId === 'companyName')).toBe(true);
  });

  it('extracts published URL only after manual confirmation screen renders', () => {
    expect(detectPublishSuccess(document, adapter).published).toBe(false);

    document.body.innerHTML = `
      <div data-board-published="true">
        <div data-published-job-url="/mock-board/naukri?publishedJobId=NAUKRI-999111"></div>
      </div>
    `;

    const status = detectPublishSuccess(document, adapter);
    expect(status.published).toBe(true);
    expect(status.ambiguous).toBe(false);
    expect(status.publishedUrl).toBe('/mock-board/naukri?publishedJobId=NAUKRI-999111');
  });

  it('flags ambiguous publish confirmation when verified URL is missing or unsafe, and sanitizes rich text', async () => {
    document.body.innerHTML = `
      <form id="naukri-post-job-form" data-board-authenticated="true">
        <div id="nb-description-editor" contenteditable="true"></div>
      </form>
    `;

    await fillFormWithAdapter(document, adapter, {
      jobDescription: '<p>Clean copy</p><img src="x" onerror="window.__xss=true" /><script>window.__xss=true</script>',
    });

    const editor = document.getElementById('nb-description-editor')!;
    expect(editor.querySelector('script')).toBeNull();
    expect(editor.querySelector('img')).toBeNull();
    expect(editor.textContent).toContain('Clean copy');

    document.body.innerHTML = `<div data-board-published="true"></div>`;
    const missingUrl = detectPublishSuccess(document, adapter);
    expect(missingUrl.published).toBe(false);
    expect(missingUrl.ambiguous).toBe(true);

    document.body.innerHTML = `
      <div data-board-published="true">
        <div data-published-job-url="javascript:alert(1)"></div>
      </div>
    `;
    const unsafeUrl = detectPublishSuccess(document, adapter);
    expect(unsafeUrl.published).toBe(false);
    expect(unsafeUrl.ambiguous).toBe(true);
  });
});

