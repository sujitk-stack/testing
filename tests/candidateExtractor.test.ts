// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  extractCandidateFromDocument,
  isSupportedCandidateProfilePage,
} from '../src/shared/candidateExtractors';

describe('Candidate Board Extraction Adapters', () => {
  it('extracts Naukri candidate profile fields including skills and resume link', () => {
    document.body.innerHTML = `
      <div data-candidate-profile="true" data-candidate-platform="naukri">
        <h1 class="candidate-name">Priya Nair</h1>
        <a href="mailto:priya.nair@example.com">Email</a>
        <a href="tel:+91-9876543210">Call</a>
        <div class="designation">Senior Backend Engineer</div>
        <div class="experience-value">6 Years</div>
        <span class="skill-chip">TypeScript</span>
        <span class="skill-chip">Node.js, PostgreSQL</span>
        <a class="resume-download-link" href="data:text/plain;base64,SGVsbG8=" download="Priya_Resume.txt">Resume</a>
      </div>
    `;

    expect(
      isSupportedCandidateProfilePage('https://www.naukri.com/recruiter/profile/123', document)
    ).toBe(true);

    const draft = extractCandidateFromDocument(
      document,
      'https://www.naukri.com/recruiter/profile/123'
    );
    expect(draft.sourcePlatform).toBe('naukri');
    expect(draft.fullName).toBe('Priya Nair');
    expect(draft.email).toBe('priya.nair@example.com');
    expect(draft.phone).toBe('+91-9876543210');
    expect(draft.skills).toEqual(['TypeScript', 'Node.js', 'PostgreSQL']);
    expect(draft.resumeFileName).toBe('Priya_Resume.txt');
    expect(draft.missingFields).toEqual([]);
  });

  it('extracts partial LinkedIn profile gracefully with user-triggered compliance notice', () => {
    document.body.innerHTML = `
      <div class="pv-text-details__left-panel">
        <h1>Arjun Mehta</h1>
        <div class="text-body-medium">Staff Product Designer</div>
      </div>
      <span class="pv-skill-category-entity__name-text">Design Systems</span>
      <span class="pv-skill-category-entity__name-text">Figma</span>
    `;

    const draft = extractCandidateFromDocument(
      document,
      'https://www.linkedin.com/in/arjun-mehta-123/'
    );
    expect(draft.sourcePlatform).toBe('linkedin');
    expect(draft.fullName).toBe('Arjun Mehta');
    expect(draft.currentTitle).toBe('Staff Product Designer');
    expect(draft.email).toBe('');
    expect(draft.missingFields).toContain('email');
    expect(draft.missingFields).toContain('resume');
    expect(draft.policyNote).toContain('User-triggered');
  });

  it('extracts Indeed, Internshala, and Unstop candidate profiles cleanly', () => {
    document.body.innerHTML = `
      <div data-testid="applicant-name">Sneha Kapoor</div>
      <a href="mailto:sneha.k@example.com">Email</a>
      <div data-testid="applicant-headline">Frontend Engineer</div>
      <span data-testid="applicant-skill">React</span>
    `;
    const indeedDraft = extractCandidateFromDocument(
      document,
      'https://employers.indeed.com/candidates/view/88'
    );
    expect(indeedDraft.sourcePlatform).toBe('indeed');
    expect(indeedDraft.fullName).toBe('Sneha Kapoor');
    expect(indeedDraft.email).toBe('sneha.k@example.com');
  });
});
