// GET /api/health - quick check that the server is up and which mode it runs in.
import express from 'express';
import { config } from '../config/env.js';

const router = express.Router();

router.get('/', (req, res) => {
  res.json({ status: 'UP', cloudMode: config.cloudMode, time: new Date().toISOString() });
});

export default router;
