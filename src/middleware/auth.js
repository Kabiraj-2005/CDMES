// Login checks using JSON Web Tokens (JWT).
// After login the browser receives a signed token and sends it back on every request
// in the header:  Authorization: Bearer <token>
// Note: this controls what each USER may do in the app. What the SERVER may do in AWS
// is controlled separately by the EC2 instance's IAM role.
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

export const ROLES = { CITIZEN: 'citizen', AUTHORITY: 'authority' };

export function createToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    config.jwtSecret,
    { expiresIn: '8h' },
  );
}

function readToken(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    return jwt.verify(header.slice(7), config.jwtSecret);
  } catch {
    return null; // expired or fake token
  }
}

// Route needs a logged-in user.
export function requireLogin(req, res, next) {
  req.user = readToken(req);
  if (!req.user) return res.status(401).json({ error: 'Please log in' });
  next();
}

// Route works for guests too, but we note who the user is if they are logged in.
export function optionalLogin(req, res, next) {
  req.user = readToken(req);
  next();
}

// Route needs a logged-in user with a specific role, e.g. requireRole('authority').
export function requireRole(role) {
  return (req, res, next) => {
    requireLogin(req, res, () => {
      if (req.user.role !== role) return res.status(403).json({ error: 'You do not have permission for this' });
      next();
    });
  };
}
