import { protect, authorize } from './auth.middleware.js';
import { loadCurrentUser } from './currentUser.middleware.js';
import { csrfGuard } from './csrf.middleware.js';
import { ROLES } from '../constants/index.js';

// Admin guard chain. Owner: Ketul. Shared: every /api/admin router starts with
//   router.use(adminOnly);
// logged in -> role ADMIN -> still active in the DB -> CSRF header on writes.
export const adminOnly = [protect, authorize(ROLES.ADMIN), loadCurrentUser, csrfGuard];
