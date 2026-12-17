import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Info,
  Loader2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  captureCandidateApi,
  checkCandidateDuplicateApi,
  issueCaptureSessionToken,
} from '../services/atsApi';
import {
  CANDIDATE_SOURCE_LABELS,
  CANDIDATE_STAGES,
  type CandidateRecord,
  type CandidateStage,
  type DuplicateCheckResult,
  type ExtractedCandidateDraft,
  type JobRequisition,
  type ResumeUploadPayload,
} from '../shared/types';

interface CandidateCapturePreviewModalProps {
  isOpen: boolean;
  draft: ExtractedCandidateDraft | null;
  jobs: JobRequisition[];
  defaultJobId?: string;
  onClose: () => void;
  onSaved: (candidate: CandidateRecord, action: 'created' | 'updated') => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Unable to read selected resume file.'));
    reader.readAsDataURL(file);
  });
}

export function CandidateCapturePreviewModal({
  isOpen,
  draft,
  jobs,
  defaultJobId,
  onClose,
  onSaved,
}: CandidateCapturePreviewModalProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [profileUrl, setProfileUrl] = useState('');
  const [currentTitle, setCurrentTitle] = useState('');
  const [experienceSummary, setExperienceSummary] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [jobId, setJobId] = useState('');
  const [stage, setStage] = useState<CandidateStage>('Sourced');
  const [resumeUpload, setResumeUpload] = useState<ResumeUploadPayload | null>(null);

  const [duplicateInfo, setDuplicateInfo] = useState<DuplicateCheckResult | null>(null);
  const [conflictRequired, setConflictRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !draft) return;

    setFullName(draft.fullName);
    setEmail(draft.email);
    setPhone(draft.phone);
    setProfileUrl(draft.profileUrl);
    setCurrentTitle(draft.currentTitle);
    setExperienceSummary(draft.experienceSummary);
    setSkillsText(draft.skills.join(', '));
    setJobId(defaultJobId || jobs[0]?.id || '');
    setStage('Sourced');
    setConflictRequired(false);
    setErrorMessage(null);
    setSuccessMessage(null);

    if (draft.resumeUrl && draft.resumeUrl.startsWith('data:')) {
      const commaIdx = draft.resumeUrl.indexOf(',');
      const mimeMatch = draft.resumeUrl.match(/^data:([^;]+);base64,/i);
      if (commaIdx > 0) {
        setResumeUpload({
          fileName: draft.resumeFileName || 'captured-resume.txt',
          mimeType: mimeMatch?.[1] || 'text/plain',
          contentBase64: draft.resumeUrl.slice(commaIdx + 1),
        });
      } else {
        setResumeUpload(null);
      }
    } else {
      setResumeUpload(null);
    }

    void checkCandidateDuplicateApi({
      fullName: draft.fullName,
      email: draft.email,
      phone: draft.phone,
      profileUrl: draft.profileUrl,
    })
      .then(setDuplicateInfo)
      .catch(() => setDuplicateInfo(null));
  }, [isOpen, draft, jobs, defaultJobId]);

  if (!isOpen || !draft) return null;

  const handleResumeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    try {
      const contentBase64 = await fileToBase64(file);
      setResumeUpload({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to attach file.');
    }
  };

  const handleSubmit = async (resolution: 'auto' | 'merge' | 'create_new' = 'auto') => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (!fullName.trim()) {
      setErrorMessage('Full name is required before saving to ATS.');
      return;
    }
    if (!jobId) {
      setErrorMessage('Select a target job requisition.');
      return;
    }

    setSaving(true);
    try {
      const { token } = await issueCaptureSessionToken();
      const res = await captureCandidateApi(token, {
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        profileUrl: profileUrl.trim(),
        currentTitle: currentTitle.trim(),
        experienceSummary: experienceSummary.trim(),
        skills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        sourcePlatform: draft.sourcePlatform,
        jobId,
        stage,
        resume: resumeUpload,
        resolution,
      });

      if (res.status === 409) {
        setDuplicateInfo(res.duplicate ?? null);
        setConflictRequired(true);
        setErrorMessage(
          res.error || 'Existing candidate conflict detected. Choose Merge Existing or Save as New.'
        );
        return;
      }

      if (!res.ok || !res.candidate) {
        setErrorMessage(res.error || 'Could not save candidate into ATS pipeline.');
        return;
      }

      const action = res.action ?? 'created';
      setSuccessMessage(
        action === 'updated'
          ? `Merged updates into existing record for ${res.candidate.fullName}.`
          : `Saved ${res.candidate.fullName} to pipeline.`
      );
      onSaved(res.candidate, action);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected capture failure.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="capture-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <UserPlus className="h-5 w-5 text-[#3B5BDB]" aria-hidden="true" />
            <div>
              <h2 id="capture-modal-title" className="text-base font-bold text-slate-900">
                Save Candidate to AiQod ATS
              </h2>
              <p className="text-xs text-slate-500">
                Source: {CANDIDATE_SOURCE_LABELS[draft.sourcePlatform]} · Captured{' '}
                {draft.extractedFields.length} fields
                {draft.missingFields.length > 0 && ` · ${draft.missingFields.length} unavailable`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close capture preview"
            className="rounded-md p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {draft.policyNote && (
            <div className="flex items-start gap-2.5 rounded-lg border border-indigo-200 bg-[#EEF2FF] p-3 text-xs text-slate-800">
              <Info className="h-4 w-4 shrink-0 text-[#3B5BDB] mt-0.5" aria-hidden="true" />
              <span>{draft.policyNote}</span>
            </div>
          )}

          {duplicateInfo && duplicateInfo.status !== 'none' && (
            <div
              className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${
                duplicateInfo.status === 'conflict' || conflictRequired
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {duplicateInfo.status === 'conflict'
                    ? 'Potential Candidate Conflict Detected'
                    : 'Existing Candidate Match Found'}
                </div>
                <div>{duplicateInfo.reason}</div>
                {duplicateInfo.matches.map((m) => (
                  <div key={m.candidateId} className="text-[11px] opacity-90">
                    Existing: <strong>{m.fullName}</strong> ({m.email || m.phone || m.profileUrl}) ·
                    Matched on {m.matchedOn.join(', ')}
                  </div>
                ))}
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {errorMessage}
            </div>
          )}

          {successMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Target Requisition & Pipeline Stage */}
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="cap-job-id" className="block text-xs font-semibold text-slate-700">
                Relevant Job Requisition *
              </label>
              <select
                id="cap-job-id"
                value={jobId}
                onChange={(e) => setJobId(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              >
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.code} · {j.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cap-stage" className="block text-xs font-semibold text-slate-700">
                Candidate Stage
              </label>
              <select
                id="cap-stage"
                value={stage}
                onChange={(e) => setStage(e.target.value as CandidateStage)}
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              >
                {CANDIDATE_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Review & Edit Extracted Fields */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="cap-full-name" className="block text-xs font-medium text-slate-700">
                Full Name *
              </label>
              <input
                id="cap-full-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cap-current-title" className="block text-xs font-medium text-slate-700">
                Current Job Title
              </label>
              <input
                id="cap-current-title"
                type="text"
                value={currentTitle}
                onChange={(e) => setCurrentTitle(e.target.value)}
                placeholder="Not shown on profile"
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cap-email" className="block text-xs font-medium text-slate-700">
                Email Address
              </label>
              <input
                id="cap-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter if masked on board"
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cap-phone" className="block text-xs font-medium text-slate-700">
                Phone Number
              </label>
              <input
                id="cap-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91-98..."
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cap-exp" className="block text-xs font-medium text-slate-700">
                Work Experience
              </label>
              <input
                id="cap-exp"
                type="text"
                value={experienceSummary}
                onChange={(e) => setExperienceSummary(e.target.value)}
                placeholder="e.g. 6 Years"
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cap-url" className="block text-xs font-medium text-slate-700">
                Profile URL
              </label>
              <input
                id="cap-url"
                type="url"
                value={profileUrl}
                onChange={(e) => setProfileUrl(e.target.value)}
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cap-skills" className="block text-xs font-medium text-slate-700">
                Skills (comma-separated)
              </label>
              <input
                id="cap-skills"
                type="text"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="TypeScript, React, Node.js"
                className="mt-1 w-full min-h-[40px] rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-[#3B5BDB] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 rounded-lg border border-slate-200 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs">
                  <FileText className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span className="font-medium text-slate-700">
                    Resume:{' '}
                    {resumeUpload ? (
                      <span className="text-emerald-700 font-semibold">{resumeUpload.fileName}</span>
                    ) : (
                      <span className="text-slate-500">None attached yet (optional)</span>
                    )}
                  </span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{resumeUpload ? 'Replace File' : 'Attach Resume'}</span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.txt"
                    onChange={(e) => void handleResumeFileChange(e)}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>

          {conflictRequired ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSubmit('merge')}
                className="min-h-[40px] rounded-md border border-[#3B5BDB] bg-white px-4 py-2 text-xs font-semibold text-[#3B5BDB] hover:bg-[#EEF2FF] disabled:opacity-50"
              >
                Merge with Existing
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSubmit('create_new')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#3B5BDB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4] disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save as New Candidate</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit('auto')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#3B5BDB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#2F4BC4] disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save to ATS</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
