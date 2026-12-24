import { AsyncLocalStorage } from 'node:async_hooks';

interface RequestContext {
  /** Set by ImpersonationGuard. */
  impersonationId?: string;
}

/** Facts about the current request for code that isn't handed the request, e.g. the activity log. */
export const requestContext = new AsyncLocalStorage<RequestContext>();
