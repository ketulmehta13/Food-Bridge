// Walks the real Express routers and lists every route under /api/donor, /api/notifications,
// /api/impact, /api/admin and /api/reports with its full middleware chain. Used by the security tests (and the audit
// table), so a new route is covered automatically.
import apiRouter from '../../src/routes/index.js';
import { protect, requireVerified } from '../../src/middlewares/auth.middleware.js';
import { loadCurrentUser } from '../../src/middlewares/currentUser.middleware.js';
import { csrfGuard, requireJson, rejectBody } from '../../src/middlewares/csrf.middleware.js';
import { donationPhotosUpload } from '../../src/middlewares/upload.middleware.js';
import {
  createDonationLimiter,
  photoUploadLimiter,
  otpLimiter,
  writeLimiter,
} from '../../src/middlewares/donorLimits.middleware.js';
import { publicImpactLimiter } from '../../src/middlewares/impactLimits.middleware.js';
import { adminWriteLimiter } from '../../src/middlewares/admin.middleware.js';
import { loadMyEditableDonation } from '../../src/controllers/donor.controller.js';
import { reportLimiter, reportEvidenceUpload } from '../../src/middlewares/reportLimits.middleware.js';
import { checkEvidenceAllowed } from '../../src/controllers/report.controller.js';

export const AUDITED_MOUNTS = ['/donor', '/notifications', '/impact', '/admin', '/reports'];

/** Router-level middleware of every router mounted at a path (several routers may share one). */
export const routerChains = (rawPath) =>
  apiRouter.stack
    .filter((mount) => !mount.route && mount.rawPath === rawPath)
    .map((mount) => mount.handle.stack.filter((l) => !l.route).map((l) => classify(l.handle)));

const KNOWN = new Map([
  [protect, 'protect'],
  [requireVerified, 'requireVerified'],
  [loadCurrentUser, 'loadCurrentUser'],
  [csrfGuard, 'csrfGuard'],
  [requireJson, 'requireJson'],
  [rejectBody, 'rejectBody'],
  [donationPhotosUpload, 'upload'],
  [createDonationLimiter, 'limiter:createDonation'],
  [photoUploadLimiter, 'limiter:photoUpload'],
  [otpLimiter, 'limiter:otp'],
  [writeLimiter, 'limiter:write'],
  [publicImpactLimiter, 'limiter:publicImpact'],
  [adminWriteLimiter, 'limiter:adminWrite'],
  [loadMyEditableDonation, 'preCheck:editableDonation'],
  [reportLimiter, 'limiter:report'],
  [reportEvidenceUpload, 'upload'],
  [checkEvidenceAllowed, 'preCheck:reportEvidence'],
]);

/** Name a middleware: exact match for exported ones, fingerprint for factory-made closures. */
const classify = (fn) => {
  if (KNOWN.has(fn)) return KNOWN.get(fn);
  const src = Function.prototype.toString.call(fn);
  if (src.includes("for (const part of ['params', 'query', 'body'])")) return 'validate';
  if (src.includes('types.includes(req.user.userType)')) return 'requireUserType';
  if (src.includes('roles.includes(req.user.role)')) return 'authorize';
  if (typeof fn.resetKey === 'function') return 'limiter:other';
  if (src.includes('multipart/form-data')) return 'upload';
  if (src.includes('Promise.resolve(fn(req, res, next))')) return 'handler';
  return `unknown:${fn.name || 'anonymous'}`;
};

/**
 * @returns {Array<{ method: string, path: string, chain: string[] }>}
 */
export const collectRoutes = () => {
  const routes = [];
  for (const mount of apiRouter.stack) {
    if (mount.route || !AUDITED_MOUNTS.includes(mount.rawPath)) continue;
    const prefix = `/api${mount.rawPath}`;
    const routerLevel = mount.handle.stack.filter((l) => !l.route).map((l) => classify(l.handle));
    for (const layer of mount.handle.stack.filter((l) => l.route)) {
      const chain = [...routerLevel, ...layer.route.stack.map((s) => classify(s.handle))];
      for (const method of Object.keys(layer.route.methods)) {
        routes.push({ method: method.toUpperCase(), path: `${prefix}${layer.route.path}`, chain });
      }
    }
  }
  return routes;
};

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const isWrite = (r) => WRITE.has(r.method);
export const isPublic = (r) => !r.chain.includes('protect');
