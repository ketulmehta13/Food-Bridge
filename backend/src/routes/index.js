import { Router } from 'express';
import mongoose from 'mongoose';
import { ApiResponse } from '../utils/ApiResponse.js';
import authRoutes from './auth.routes.js';
import userRoutes from './user.routes.js';
import ngoRoutes from './ngo.routes.js';
import donorRoutes from './donor.routes.js';
import notificationRoutes from './notification.routes.js';
import impactRoutes from './impact.routes.js';

const router = Router();

// Health check: GET /api/health
router.get('/health', (req, res) => {
  const dbStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  ApiResponse.send(
    res,
    200,
    {
      status: 'ok',
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      database: dbStates[mongoose.connection.readyState] ?? 'unknown',
    },
    'FoodBridge API is running'
  );
});

// Feature routers. Add new endpoints inside each feature's own routes file,
// not here, so this file rarely changes (avoids merge conflicts).
router.use('/auth', authRoutes); //   -> /api/auth/*   (Ketul)
router.use('/users', userRoutes); // -> /api/users/*  (Ketul)
router.use('/ngo', ngoRoutes); //     -> /api/ngo/*    (Ketul)
router.use('/donor', donorRoutes); // -> /api/donor/*  (Jay)
router.use('/notifications', notificationRoutes); // -> /api/notifications/* (shared)
router.use('/impact', impactRoutes); // -> /api/impact/* (public + /me)

// Still to be mounted when built:
// router.use('/admin', adminRoutes); // -> /api/admin/*

export default router;
