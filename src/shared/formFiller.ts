import type {
  BoardAdapterConfig,
  FieldMappingRule,
  FillExecutionResult,
  UnfilledFieldReport,
} from './types';

const PROTECTED_SUBMIT_PATTERN = /\b(post|publish|submit|confirm\s+post|post\s+job)\b/i;

/**
 * Safety invariant: Automation must NEVER click final submission controls.
 */
export function isProtectedSubmitControl(element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  const typeAttr = (element.getAttribute('type') || '').toLowerCase();
  const actionAttr = (element.getAttribute('data-action') || '').toLowerCase();
  const testId = (element.getAttribute('data-testid') || '').toLowerCase();
  const text = (element.textContent || '').trim();

  if (typeAttr === 'submit') return true;
  if (actionAttr === 'publish' || actionAttr === 'submit' || actionAttr === 'post-job') return true;
  if (testId.includes('publish') || testId.includes('submit-job')) return true;
  if ((tag === 'button' || tag === 'a') && PROTECTED_SUBMIT_PATTERN.test(text)) return true;
  return false;
}

export function detectLoginState(
  doc: Document,
  currentUrl: string,
  adapter: BoardAdapterConfig
): 'authenticated' | 'unauthenticated' | 'unknown' {
  const { unauthenticatedSelectors, authenticatedSelectors, loginUrlPatterns } = adapter.loginDetection;

  for (const selector of unauthenticatedSelectors) {
    if (doc.querySelector(selector)) {
      return 'unauthenticated';
    }
  }

  for (const pattern of loginUrlPatterns) {
    if (currentUrl.toLowerCase().includes(pattern.toLowerCase())) {
      return 'unauthenticated';
    }
  }

  for (const selector of authenticatedSelectors) {
    if (doc.querySelector(selector)) {
      return 'authenticated';
    }
  }

  return 'unknown';
}

export function waitForFormReady(
  doc: Document,
  adapter: BoardAdapterConfig,
  timeoutMsOverride?: number
): Promise<boolean> {
  const { formRootSelector, requiredReadySelectors, timeoutMs } = adapter.readinessDetection;
  const maxWait = timeoutMsOverride ?? timeoutMs;

  const isReady = (): boolean => {
    if (formRootSelector && !doc.querySelector(formRootSelector)) {
      return false;
    }
    return requiredReadySelectors.every((sel) => doc.querySelector(sel) !== null);
  };

  if (isReady()) {
    return Promise.resolve(true);
  }

  const rootNode = doc.body || doc.documentElement;
  if (!rootNode || typeof MutationObserver === 'undefined') {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    let settled = false;
    const observer = new MutationObserver(() => {
      if (!settled && isReady()) {
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve(true);
      }
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        observer.disconnect();
        resolve(isReady());
      }
    }, maxWait);

    observer.observe(rootNode, { childList: true, subtree: true, attributes: true });
  });
}

function setNativeControlValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string
): void {
  const win = element.ownerDocument.defaultView;
  let descriptor: PropertyDescriptor | undefined;

  if (win && element instanceof win.HTMLInputElement) {
    descriptor = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value');
  } else if (win && element instanceof win.HTMLTextAreaElement) {
    descriptor = Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value');
  } else if (win && element instanceof win.HTMLSelectElement) {
    descriptor = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value');
  }

  if (descriptor?.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }
}

function dispatchControlEvents(doc: Document, element: Element, eventNames: string[]): void {
  const EventCtor = doc.defaultView?.Event ?? Event;
  for (const name of eventNames) {
    element.dispatchEvent(new EventCtor(name, { bubbles: true, cancelable: true }));
  }
}

function fillSelectField(
  doc: Document,
  element: HTMLSelectElement,
  desiredValue: string
): boolean {
  const normalizedTarget = desiredValue.trim().toLowerCase();
  const options = Array.from(element.options);
  const matched = options.find(
    (opt) =>
      opt.value.trim().toLowerCase() === normalizedTarget ||
      opt.textContent?.trim().toLowerCase() === normalizedTarget
  );

  if (!matched) return false;
  setNativeControlValue(element, matched.value);
  dispatchControlEvents(doc, element, ['input', 'change', 'blur']);
  return true;
}

async function fillTypeaheadField(
  doc: Document,
  element: HTMLInputElement,
  desiredValue: string,
  optionSelector = '[role="option"]'
): Promise<boolean> {
  if (isProtectedSubmitControl(element)) return false;

  element.focus();
  setNativeControlValue(element, desiredValue);
  dispatchControlEvents(doc, element, ['input']);

  const findMatchingOption = (): Element | null => {
    const candidates = Array.from(doc.querySelectorAll(optionSelector));
    const lowerTarget = desiredValue.trim().toLowerCase();
    return (
      candidates.find((item) => item.textContent?.trim().toLowerCase() === lowerTarget) ??
      candidates.find((item) => item.textContent?.trim().toLowerCase().includes(lowerTarget)) ??
      null
    );
  };

  let matchedOption = findMatchingOption();

  if (!matchedOption && doc.body && typeof MutationObserver !== 'undefined') {
    matchedOption = await new Promise<Element | null>((resolve) => {
      let resolved = false;
      const observer = new MutationObserver(() => {
        const found = findMatchingOption();
        if (found && !resolved) {
          resolved = true;
          observer.disconnect();
          clearTimeout(timer);
          resolve(found);
        }
      });

      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          observer.disconnect();
          resolve(findMatchingOption());
        }
      }, 1500);

      observer.observe(doc.body, { childList: true, subtree: true });
    });
  }

  if (!matchedOption || isProtectedSubmitControl(matchedOption)) {
    return false;
  }

  const MouseEventCtor = doc.defaultView?.MouseEvent ?? MouseEvent;
  matchedOption.dispatchEvent(new MouseEventCtor('mousedown', { bubbles: true, cancelable: true }));
  if (matchedOption instanceof (doc.defaultView?.HTMLElement ?? HTMLElement)) {
    matchedOption.click();
  } else {
    matchedOption.dispatchEvent(new MouseEventCtor('click', { bubbles: true, cancelable: true }));
  }
  dispatchControlEvents(doc, element, ['change', 'blur']);
  return true;
}

function fillRichTextField(doc: Document, element: HTMLElement, htmlValue: string): boolean {
  if (!element.isContentEditable && element.getAttribute('contenteditable') !== 'true') {
    return false;
  }

  element.replaceChildren();
  const ParserCtor = doc.defaultView?.DOMParser ?? (typeof DOMParser !== 'undefined' ? DOMParser : null);
  if (ParserCtor) {
    const parsedDoc = new ParserCtor().parseFromString(htmlValue, 'text/html');
    const paragraphs = Array.from(parsedDoc.body.querySelectorAll('p'));
    if (paragraphs.length > 0) {
      for (const p of paragraphs) {
        const node = doc.createElement('p');
        node.textContent = p.textContent ?? '';
        element.appendChild(node);
      }
    } else {
      element.textContent = parsedDoc.body.textContent ?? '';
    }
  } else {
    element.textContent = htmlValue.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  dispatchControlEvents(doc, element, ['input', 'change', 'blur']);
  return true;
}

async function applyRuleToDom(
  doc: Document,
  rule: FieldMappingRule,
  value: string
): Promise<{ ok: boolean; reason?: string }> {
  const target = doc.querySelector(rule.selector);
  if (!target) {
    return { ok: false, reason: `Field control (${rule.selector}) was not found on the page.` };
  }

  if (isProtectedSubmitControl(target)) {
    return { ok: false, reason: 'Blocked protected submit control.' };
  }

  const win = doc.defaultView;
  const HTMLEl = win?.HTMLElement ?? HTMLElement;
  const HTMLInputEl = win?.HTMLInputElement ?? HTMLInputElement;
  const HTMLTextAreaEl = win?.HTMLTextAreaElement ?? HTMLTextAreaElement;
  const HTMLSelectEl = win?.HTMLSelectElement ?? HTMLSelectElement;

  let filled = false;
  let failureReason = `Could not apply value to ${rule.boardFieldLabel}.`;

  if (rule.type === 'text' && target instanceof HTMLInputEl) {
    setNativeControlValue(target, value);
    dispatchControlEvents(doc, target, ['input', 'change', 'blur']);
    filled = true;
  } else if (rule.type === 'textarea' && target instanceof HTMLTextAreaEl) {
    setNativeControlValue(target, value);
    dispatchControlEvents(doc, target, ['input', 'change', 'blur']);
    filled = true;
  } else if (rule.type === 'select' && target instanceof HTMLSelectEl) {
    filled = fillSelectField(doc, target, value);
    if (!filled) {
      failureReason = `Dropdown option matching "${value}" was not found for ${rule.boardFieldLabel}.`;
    }
  } else if (rule.type === 'typeahead' && target instanceof HTMLInputEl) {
    filled = await fillTypeaheadField(doc, target, value, rule.typeaheadOptionSelector);
    if (!filled) {
      failureReason = `No selectable suggestion matched "${value}" in ${rule.boardFieldLabel}.`;
    }
  } else if (rule.type === 'richtext' && target instanceof HTMLEl) {
    filled = fillRichTextField(doc, target, value);
    if (!filled) {
      failureReason = `Rich-text editor target ${rule.selector} is not editable.`;
    }
  }

  if (filled && target instanceof HTMLEl) {
    target.setAttribute('data-ats-filled', 'true');
    target.removeAttribute('data-ats-unfilled');
  } else if (target instanceof HTMLEl) {
    target.setAttribute('data-ats-unfilled', 'true');
  }

  return filled ? { ok: true } : { ok: false, reason: failureReason };
}

export async function fillFormWithAdapter(
  doc: Document,
  adapter: BoardAdapterConfig,
  mappedValues: Record<string, string>
): Promise<FillExecutionResult> {
  const startedAt = Date.now();
  const filledFields: string[] = [];
  const unfilledFields: UnfilledFieldReport[] = [];

  for (const rule of adapter.fieldMappings) {
    const val = mappedValues[rule.boardFieldId];
    if (!val) {
      unfilledFields.push({
        boardFieldId: rule.boardFieldId,
        label: rule.boardFieldLabel,
        reason: 'No ATS value provided; complete manually if needed.',
        required: rule.required,
      });
      continue;
    }

    const res = await applyRuleToDom(doc, rule, val);
    if (res.ok) {
      filledFields.push(rule.boardFieldId);
    } else {
      unfilledFields.push({
        boardFieldId: rule.boardFieldId,
        label: rule.boardFieldLabel,
        reason: res.reason ?? 'Failed to fill field.',
        required: rule.required,
      });
    }
  }

  return {
    filledFields,
    unfilledFields,
    durationMs: Math.max(1, Date.now() - startedAt),
    requiresManualAction: unfilledFields.some((f) => f.required),
  };
}

function isSafeVerifiedUrl(url: string): boolean {
  if (url.startsWith('/mock-board/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function detectPublishSuccess(
  doc: Document,
  adapter: BoardAdapterConfig
): { published: boolean; publishedUrl: string | null; ambiguous: boolean; reason?: string } {
  const { confirmationSelector, publishedUrlSelector, publishedUrlAttribute } = adapter.successDetection;
  if (!confirmationSelector) {
    return { published: false, publishedUrl: null, ambiguous: false };
  }

  const confirmEl = doc.querySelector(confirmationSelector);
  if (!confirmEl) {
    return { published: false, publishedUrl: null, ambiguous: false };
  }

  let publishedUrl: string | null = null;
  if (publishedUrlSelector) {
    const urlEl = doc.querySelector(publishedUrlSelector);
    if (urlEl) {
      publishedUrl = publishedUrlAttribute
        ? urlEl.getAttribute(publishedUrlAttribute)?.trim() || null
        : urlEl.textContent?.trim() || null;
    }

    if (!publishedUrl || !isSafeVerifiedUrl(publishedUrl)) {
      return {
        published: false,
        publishedUrl: null,
        ambiguous: true,
        reason:
          'Confirmation banner appeared, but a verified published job URL could not be extracted. Please confirm publication manually.',
      };
    }
  }

  return { published: true, publishedUrl, ambiguous: false };
}
