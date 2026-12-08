import { Router } from 'express';
import { asyncHandler } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import {
  createRequest,
  approveRequest,
  rejectRequest,
  cancelRequest,
  returnLoan,
  confirmNext,
  listMyRequests,
  listIncomingRequests,
  getMyQueue,
  getItemQueue,
  getLoanDetail,
} from '../services/requests.js';

const router = Router();

router.post(
  '/items/:id/requests',
  requireAuth,
  asyncHandler(async (req, res) => {
    const request = await createRequest(req.user, req.params.id, req.body || {});
    res.status(201).json({ request });
  }),
);

router.get(
  '/requests/mine',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ requests: await listMyRequests(req.user.id) });
  }),
);

router.get(
  '/requests/incoming',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ requests: await listIncomingRequests(req.user.id) });
  }),
);

router.post(
  '/requests/:id/approve',
  requireAuth,
  asyncHandler(async (req, res) => {
    const loanId = await approveRequest(req.user, req.params.id);
    res.json({ ok: true, loan_id: loanId });
  }),
);

router.post(
  '/requests/:id/reject',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ request: await rejectRequest(req.user, req.params.id, req.body || {}) });
  }),
);

router.post(
  '/requests/:id/cancel',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ request: await cancelRequest(req.user, req.params.id) });
  }),
);

router.post(
  '/requests/:id/confirm',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await confirmNext(req.user, req.params.id));
  }),
);

router.get(
  '/queue/mine',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ queue: await getMyQueue(req.user.id) });
  }),
);

router.get(
  '/queue/item/:itemId',
  asyncHandler(async (req, res) => {
    res.json(await getItemQueue(req.params.itemId, req.user));
  }),
);

router.post(
  '/loans/:id/return',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await returnLoan(req.user, req.params.id));
  }),
);

router.get(
  '/loans/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ loan: await getLoanDetail(req.params.id, req.user) });
  }),
);

export default router;
