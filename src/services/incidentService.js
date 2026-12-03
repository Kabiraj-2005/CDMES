// Business logic for incidents: create, find, list and update status.
import crypto from 'crypto';
import { config } from '../config/env.js';
import { putItem, getItem, scanItems } from '../providers/dbProvider.js';
import { uploadFile } from '../providers/storageProvider.js';
import { sendMessage } from '../providers/queueProvider.js';

export const INCIDENT_TYPES = ['FIRE', 'FLOOD', 'EARTHQUAKE', 'ROAD_ACCIDENT', 'MEDICAL', 'OTHER'];

// QUEUED      -> just submitted, waiting for the worker
// VERIFIED    -> worker has checked it and set a priority
// IN_PROGRESS -> an authority is handling it
// RESOLVED / REJECTED -> closed
export const STATUSES = ['QUEUED', 'VERIFIED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'];

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function makeTrackingCode() {
  return 'INC-' + crypto.randomBytes(4).toString('hex').toUpperCase(); // e.g. INC-3F9A1C2B
}

// Steps: 1) save files to S3  2) save the record in DynamoDB  3) put a job on SQS.
export async function createIncident(body, files, user) {
  const type = String(body.type || '').toUpperCase();
  const description = String(body.description || '').trim();
  const address = String(body.address || '').trim();

  if (!INCIDENT_TYPES.includes(type)) throw badRequest('Choose a valid incident type');
  if (!description) throw badRequest('Description is required');
  if (!address) throw badRequest('Location is required');

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const attachments = [];
  for (const file of files) {
    attachments.push(await uploadFile(id, file));
  }

  const incident = {
    id,
    trackingCode: makeTrackingCode(),
    type,
    title: String(body.title || '').trim() || `${type.replace('_', ' ')} report`,
    description,
    address,
    reporter: {
      userId: user ? user.id : null,
      name: String(body.reporterName || (user && user.name) || 'Anonymous').trim(),
      phone: String(body.reporterPhone || '').trim(),
    },
    attachments,
    priority: 'PENDING',
    status: 'QUEUED',
    history: [{ status: 'QUEUED', note: 'Report submitted', by: 'System', at: now }],
    createdAt: now,
    updatedAt: now,
  };

  await putItem(config.incidentsTable, incident);
  await sendMessage({ incidentId: id });
  return incident;
}

// Public tracking: anyone with the code can see progress, but not the reporter's details.
export async function findByTrackingCode(code) {
  const all = await scanItems(config.incidentsTable);
  const incident = all.find((item) => item.trackingCode === code.trim().toUpperCase());
  if (!incident) return null;
  const { reporter, attachments, ...publicView } = incident;
  return publicView;
}

export async function listIncidents(onlyForUserId = null) {
  let all = await scanItems(config.incidentsTable);
  if (onlyForUserId) all = all.filter((item) => item.reporter.userId === onlyForUserId);
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)); // newest first
}

export async function getIncident(id) {
  return getItem(config.incidentsTable, id);
}

export async function updateStatus(id, status, note, byName) {
  if (!STATUSES.includes(status)) throw badRequest('Invalid status');
  const incident = await getItem(config.incidentsTable, id);
  if (!incident) return null;

  const now = new Date().toISOString();
  incident.status = status;
  incident.updatedAt = now;
  incident.history.push({ status, note: note || 'Status updated', by: byName, at: now });
  await putItem(config.incidentsTable, incident);
  return incident;
}
