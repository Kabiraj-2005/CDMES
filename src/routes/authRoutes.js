// POST /api/auth/register  - create a citizen account
// POST /api/auth/login     - get a login token
// GET  /api/auth/me        - who am I?
import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config/env.js';
import { putItem, scanItems } from '../providers/dbProvider.js';
import { createToken, requireLogin, ROLES } from '../middleware/auth.js';

const router = express.Router();

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

router.post('/register', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!name || !email.includes('@')) return res.status(400).json({ error: 'Enter your name and a valid email' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

    const users = await scanItems(config.usersTable);
    if (users.some((u) => u.email === email)) return res.status(409).json({ error: 'This email is already registered' });

    // Anyone can register, but only as a citizen. Authority accounts are created by the system.
    const user = {
      id: crypto.randomUUID(),
      name,
      email,
      role: ROLES.CITIZEN,
      passwordHash: await bcrypt.hash(password, 10),
      createdAt: new Date().toISOString(),
    };
    await putItem(config.usersTable, user);
    res.status(201).json({ token: createToken(user), user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const users = await scanItems(config.usersTable);
    const user = users.find((u) => u.email === email);

    const ok = user && (await bcrypt.compare(String(req.body.password || ''), user.passwordHash));
    if (!ok) return res.status(401).json({ error: 'Wrong email or password' });

    res.json({ token: createToken(user), user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireLogin, (req, res) => {
  res.json({ user: req.user });
});

export default router;
