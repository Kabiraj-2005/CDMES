// File storage provider for incident photos and documents.
// AWS mode:   Amazon S3 (private bucket, encrypted with SSE-S3).
// Local mode: files saved under data/uploads/.
import fs from 'fs/promises';
import path from 'path';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { config, isAwsMode } from '../config/env.js';

const s3 = new S3Client({ region: config.region });
const localFolder = () => path.join(config.dataDir, 'uploads');

// Saves one uploaded file and returns the "key" (its path inside the bucket).
export async function uploadFile(incidentId, file) {
  const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
  const key = `incidents/${incidentId}/${Date.now()}-${safeName}`;

  if (isAwsMode()) {
    await s3.send(new PutObjectCommand({
      Bucket: config.bucketName,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype,
      ServerSideEncryption: 'AES256',
    }));
  } else {
    const fullPath = path.join(localFolder(), key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.buffer);
  }

  return { key, name: file.originalname, type: file.mimetype, size: file.size };
}

// Reads a stored file back so an authority can view it.
export async function downloadFile(key) {
  if (isAwsMode()) {
    const result = await s3.send(new GetObjectCommand({ Bucket: config.bucketName, Key: key }));
    return Buffer.from(await result.Body.transformToByteArray());
  }
  return fs.readFile(path.join(localFolder(), key));
}
