import type { BrowserProvider, BrowserPage, BrowserDriverSession } from './browser-driver.js';
import type { BrowserFinalApplicationReview } from './browser-assistance-review.js';
import type { SubmissionPayloadSnapshot } from './application-submission-payload.js';
import type { JunkieFormSnapshot } from './junkie/capture.js';

interface BrowserSubmissionSession {
  details: { applicationId: string; provider: BrowserProvider; host: string };
  page: BrowserPage;
  driverSession: Pick<BrowserDriverSession, 'isConnected'>;
  submissionPayloadKey: string;
  submissionPayloadSnapshot: SubmissionPayloadSnapshot | null;
}

export interface BrowserSubmissionRuntime {
  getSession(applicationId: string): BrowserSubmissionSession | null;
  requireApplicationCapability(applicationId: string, capability: 'submit'): { host: string; platformId: string };
  requireRunningBrowserSession(session: BrowserSubmissionSession): Promise<void>;
  getBrowserFinalApplicationReview(applicationId: string): Promise<BrowserFinalApplicationReview>;
  isBrowserDebugEnabled(): boolean;
  recordBrowserDebug(
    enabled: boolean,
    scope: 'browser' | 'auto-apply',
    event: string,
    details?: Record<string, string | number | boolean | null>,
    level?: 'info' | 'warn' | 'error'
  ): void;
}

import type { ApplicationAdapterMappingConfig } from '../application-adapter-config.js';
import type { ApplicationFormModel } from './application-form-model.js';
import type { ApplicationFillPlan } from './application-fill-plan.js';
import type { BrowserFieldEvidenceRecord } from './application-field-evidence.js';

interface BrowserAutofillSession extends BrowserSubmissionSession {
  verifiedAttachments?: Array<{ controlIdentity: string; label: string; files: Array<{ name: string; sizeBytes: number; contentType: string }> }>;
  questionCache?: {
    pageUrl: string;
    selector: string;
    mutationVersion: string;
    questions: unknown[];
    capture: JunkieFormSnapshot;
  } | null;
  evidenceLedger: BrowserFieldEvidenceRecord[];
  formModelSnapshot?: ApplicationFormModel | null;
  fillPlanSnapshot?: ApplicationFillPlan | null;
}

export interface BrowserAutofillRuntime {
  getSession(applicationId: string): BrowserAutofillSession | null;
  requireApplicationCapability(applicationId: string, capability: 'autofill'): unknown;
  requireRunningBrowserSession(session: BrowserAutofillSession): Promise<void>;
  getMappingConfig(applicationId: string): ApplicationAdapterMappingConfig;
  isBrowserDebugEnabled(): boolean;
}
