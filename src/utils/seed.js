// Creates the first accounts when the users table is empty.
// Local mode: demo accounts with the password Demo@123.
// AWS mode:   only the authority account, using INITIAL_ACCOUNT_PASSWORD from .env.
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { config, isAwsMode } from '../config/env.js';
import { putItem, scanItems } from '../providers/dbProvider.js';
import { ROLES } from '../middleware/auth.js';

async function addUser(users, name, email, password, role) {
  if (users.some((u) => u.email === email)) return; // already exists
  await putItem(config.usersTable, {
    id: crypto.randomUUID(),
    name,
    email,
    role,
    passwordHash: await bcrypt.hash(password, 10), // never store plain passwords
    createdAt: new Date().toISOString(),
  });
  console.log(`Created ${role} account: ${email}`);
}

export async function createInitialAccounts() {
  const users = await scanItems(config.usersTable);

  if (isAwsMode()) {
    const password = process.env.INITIAL_ACCOUNT_PASSWORD;
    if (!password || password.length < 12) {
      throw new Error('Set INITIAL_ACCOUNT_PASSWORD (12+ characters) in .env for AWS mode');
    }
    await addUser(users, 'Control Room', 'authority@cdems.gov', password, ROLES.AUTHORITY);
    return;
  }

  await addUser(users, 'Control Room', 'authority@cdems.gov', 'Demo@123', ROLES.AUTHORITY);
  await addUser(users, 'Demo Citizen', 'citizen@cdems.gov', 'Demo@123', ROLES.CITIZEN);
}
