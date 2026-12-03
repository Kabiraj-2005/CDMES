// Database provider.
// AWS mode:   Amazon DynamoDB (NoSQL key-value tables, partition key = "id").
// Local mode: one JSON file per table inside the data/ folder.
import fs from 'fs/promises';
import path from 'path';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { config, isAwsMode } from '../config/env.js';

// The "Document" client lets us save normal JS objects instead of DynamoDB's typed format.
const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({ region: config.region }), {
  marshallOptions: { removeUndefinedValues: true },
});

// ---------- local helpers ----------
function localFile(table) {
  return path.join(config.dataDir, `${table}.json`);
}

async function readLocalTable(table) {
  try {
    return JSON.parse(await fs.readFile(localFile(table), 'utf-8'));
  } catch (err) {
    if (err.code === 'ENOENT') return []; // table file not created yet
    throw err;
  }
}

// Local writes are chained one after another so two requests can't overwrite each other.
let writeChain = Promise.resolve();

// ---------- public functions ----------
export async function putItem(table, item) {
  if (isAwsMode()) {
    await dynamo.send(new PutCommand({ TableName: table, Item: item }));
    return item;
  }

  writeChain = writeChain.catch(() => {}).then(async () => {
    const items = await readLocalTable(table);
    const index = items.findIndex((row) => row.id === item.id);
    if (index >= 0) items[index] = item;
    else items.push(item);
    await fs.mkdir(config.dataDir, { recursive: true });
    await fs.writeFile(localFile(table), JSON.stringify(items, null, 2));
  });
  await writeChain;
  return item;
}

export async function getItem(table, id) {
  if (isAwsMode()) {
    const result = await dynamo.send(new GetCommand({ TableName: table, Key: { id } }));
    return result.Item || null;
  }
  const items = await readLocalTable(table);
  return items.find((row) => row.id === id) || null;
}

// Returns every item in the table. A Scan is fine for a small project;
// a bigger system would add indexes and use Query instead.
export async function scanItems(table) {
  if (isAwsMode()) {
    const items = [];
    let startKey;
    do {
      const page = await dynamo.send(new ScanCommand({ TableName: table, ExclusiveStartKey: startKey }));
      items.push(...(page.Items || []));
      startKey = page.LastEvaluatedKey; // DynamoDB returns results in pages
    } while (startKey);
    return items;
  }
  return readLocalTable(table);
}
