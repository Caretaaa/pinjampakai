import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import {
  getRequestPayment,
  handleMidtransNotification,
  refreshPaymentByOrder,
  startRequestPayment,
} from '../services/payments.js';

export const paymentRouter = Router();
export const midtransNotificationRouter = Router();

paymentRouter.post(
  '/requests/:id/payment',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(201).json(await startRequestPayment(req.user, req.params.id, req));
  }),
);

paymentRouter.get(
  '/requests/:id/payment',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await getRequestPayment(req.user, req.params.id));
  }),
);

paymentRouter.get(
  '/payments/order/:orderId',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await refreshPaymentByOrder(req.user, req.params.orderId));
  }),
);

midtransNotificationRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await handleMidtransNotification(req.body || {}));
  }),
);
