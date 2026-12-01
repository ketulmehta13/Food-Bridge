import { Router } from 'express';
import { protect } from '../middlewares/auth.middleware.js';
import { loadCurrentUser } from '../middlewares/currentUser.middleware.js';
import { csrfGuard } from '../middlewares/csrf.middleware.js';

// Reports by any logged-in donor or NGO, mounted at /api/reports. Owner: Jay.
const router = Router();

router.use(protect, loadCurrentUser, csrfGuard);

// Endpoints are added here by the owner (see FoodBridge-Remaining-Work-and-Split.pdf).

export default router;
