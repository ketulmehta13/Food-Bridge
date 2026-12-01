import { Router } from 'express';
import { adminOnly } from '../middlewares/admin.middleware.js';

// Admin: reports review queue, mounted at /api/admin. Owner: Jay.
const router = Router();

router.use(adminOnly);

// Endpoints are added here by the owner (see FoodBridge-Remaining-Work-and-Split.pdf).

export default router;
