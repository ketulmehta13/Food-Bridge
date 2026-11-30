import { Router } from 'express';
import { protect } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { publicImpactLimiter } from '../middlewares/impactLimits.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { emptyQuery } from '../validators/common.validators.js';
import { leaderboardQuery } from '../validators/impact.validators.js';
import * as impact from '../controllers/impact.controller.js';

// Impact numbers, mounted at /api/impact. /global and /leaderboard are PUBLIC (no login,
// rate limited by IP, no personal data); /me is for any logged-in user (donor or NGO).
const router = Router();

router.get('/global', publicImpactLimiter, validate({ query: emptyQuery }), impact.getGlobal);
router.get('/leaderboard', publicImpactLimiter, validate({ query: leaderboardQuery }), impact.getLeaderboard);
router.get('/me', protect, loadCurrentUser, validate({ query: emptyQuery }), impact.getMine);

export default router;
