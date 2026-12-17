export type PostingStatus =
  | 'not_started'
  | 'connecting'
  | 'opening_board'
  | 'waiting_for_login'
  | 'filling_details'
  | 'ready_for_review'
  | 'requires_manual_action'
  | 'published'
  | 'failed';

export interface UnfilledFieldReport {
  boardFieldId: string;
  label: string;
  reason: string;
  required: boolean;
}

export interface ActivePostingSession {
  runId: string;
  jobId: string;
  jobTitle: string;
  boardId: string;
  boardName: string;
  adapterVersion: string;
  atsBaseUrl: string;
  extensionToken: string;
  tokenExpiresAt: string;
  targetTabId: number | null;
  status: PostingStatus;
  filledFields: string[];
  unfilledFields: UnfilledFieldReport[];
  publishedUrl: string | null;
  errorMessage: string | null;
  updatedAt: string;
}

export type AtsToExtensionMessage =
  | { type: 'ATS_PING'; requestId: string; atsBaseUrl?: string }
  | {
      type: 'ATS_CHECK_BOARD_SESSION';
      requestId: string;
      atsBaseUrl: string;
      boardId: string;
    }
  | {
      type: 'ATS_START_POSTING';
      requestId: string;
      atsBaseUrl: string;
      extensionToken: string;
      tokenExpiresAt: string;
      jobId: string;
      jobTitle: string;
      boardId: string;
      runId: string;
    }
  | { type: 'ATS_RESUME_AFTER_LOGIN'; requestId: string; runId: string };

export type BackgroundToContentMessage =
  | {
      type: 'EXT_EXECUTE_FILL';
      runId: string;
      adapter: unknown;
      mappedValues: Record<string, string>;
    }
  | {
      type: 'EXT_CHECK_BOARD_STATE';
      runId: string;
      adapter: unknown;
    }
  | {
      type: 'EXT_OPEN_CAPTURE_PREVIEW';
    };

export type ContentToBackgroundMessage =
  | { type: 'CONTENT_LOGIN_REQUIRED'; runId: string }
  | {
      type: 'CONTENT_FILL_RESULT';
      runId: string;
      filledFields: string[];
      unfilledFields: UnfilledFieldReport[];
      durationMs: number;
      totalFields: number;
    }
  | { type: 'CONTENT_PUBLISHED'; runId: string; publishedUrl: string | null }
  | { type: 'CONTENT_PUBLISH_UNCERTAIN'; runId: string; reason: string }
  | { type: 'CONTENT_ERROR'; runId: string; errorMessage: string }
  | {
      type: 'CONTENT_REQUEST_CAPTURE_INIT';
      candidate?: {
        fullName?: string;
        email?: string;
        phone?: string;
        profileUrl?: string;
      };
    }
  | {
      type: 'CONTENT_CHECK_DUPLICATE';
      candidate: {
        fullName?: string;
        email?: string;
        phone?: string;
        profileUrl?: string;
      };
    }
  | {
      type: 'CONTENT_SAVE_CANDIDATE';
      payload: Record<string, unknown>;
    };
