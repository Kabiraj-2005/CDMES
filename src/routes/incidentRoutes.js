// REST API for incidents.
// POST  /api/incidents                  - submit a report (guests allowed)
// GET   /api/incidents/track/:code      - track a report by its code (public)
// GET   /api/incidents/mine             - a citizen's own reports
// GET   /api/incidents                  - all reports (authority only)
// GET   /api/incidents/:id              - one report in full (authority only)
// PATCH /api/incidents/:id/status       - change status (authority only)
// GET   /api/incidents/:id/files/:index - view an attachment (authority only)
import express from 'express';
import multer from 'multer';
import { optionalLogin, requireRole, ROLES } from '../middleware/auth.js';
import {
  createIncident, findByTrackingCode, listIncidents, getIncident, updateStatus,
} from '../services/incidentService.js';
import { downloadFile } from '../providers/storageProvider.js';

const router = express.Router();

// Files are kept in memory briefly, then uploaded to S3.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 3 }, // 5 MB each, max 3 files
  fileFilter: (req, file, cb) => {
    const allowed = file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf';
    cb(allowed ? null : new Error('Only images and PDF files are allowed'), allowed);
  },
});

router.post('/', optionalLogin, upload.array('files', 3), async (req, res, next) => {
  try {
    const incident = await createIncident(req.body, req.files || [], req.user);
    res.status(201).json({ trackingCode: incident.trackingCode, incident });
  } catch (err) {
    next(err);
  }
});

router.get('/track/:code', async (req, res, next) => {
  try {
    const incident = await findByTrackingCode(req.params.code);
    if (!incident) return res.status(404).json({ error: 'No report found with that code' });
    res.json(incident);
  } catch (err) {
    next(err);
  }
});

router.get('/mine', requireRole(ROLES.CITIZEN), async (req, res, next) => {
  try {
    res.json(await listIncidents(req.user.id));
  } catch (err) {
    next(err);
  }
});

router.get('/', requireRole(ROLES.AUTHORITY), async (req, res, next) => {
  try {
    res.json(await listIncidents());
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireRole(ROLES.AUTHORITY), async (req, res, next) => {
  try {
    const incident = await getIncident(req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    res.json(incident);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', requireRole(ROLES.AUTHORITY), async (req, res, next) => {
  try {
    const incident = await updateStatus(req.params.id, req.body.status, req.body.note, req.user.name);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    res.json(incident);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/files/:index', requireRole(ROLES.AUTHORITY), async (req, res, next) => {
  try {
    const incident = await getIncident(req.params.id);
    const file = incident && incident.attachments[Number(req.params.index)];
    if (!file) return res.status(404).json({ error: 'File not found' });
    res.type(file.type).send(await downloadFile(file.key));
  } catch (err) {
    next(err);
  }
});

export default router;
