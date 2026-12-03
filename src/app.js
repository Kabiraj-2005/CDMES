// Builds the Express app: the API routes plus the website in public/.
import express from 'express';
import path from 'path';
import authRoutes from './routes/authRoutes.js';
import incidentRoutes from './routes/incidentRoutes.js';
import healthRoutes from './routes/healthRoutes.js';

export function createApp() {
  const app = express();

  app.use(express.json());
  app.use(express.static(path.join(import.meta.dirname, '..', 'public'))); // the frontend

  app.use('/api/auth', authRoutes);
  app.use('/api/incidents', incidentRoutes);
  app.use('/api/health', healthRoutes);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // One place to turn errors into JSON responses.
  app.use((err, req, res, next) => {
    const status = err.status || (err.name === 'MulterError' || err.message.startsWith('Only') ? 400 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server' : err.message });
  });

  return app;
}
