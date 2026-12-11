// Optionele koppeling met T3 Code: leest (alleen-lezen) de T3-database om te zien bij welke chat een
// Claude-sessie hoort en of die chat afgerond (settled) is, en maakt t3code://-links om een chat of
// het nieuwe-chatscherm te openen. Zonder T3 of zonder node:sqlite geeft t3Thread altijd null terug.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USERDATA = path.join(os.homedir(), '.t3', 'userdata');
const DB_FILE = process.env.PIXEL_T3_DB || path.join(USERDATA, 'statev2.sqlite');
let environmentId = null;
try { environmentId = fs.readFileSync(path.join(USERDATA, 'environment-id'), 'utf8').trim() || null; } catch {}

export const t3Available = () => !!environmentId;
// T3 opent het nieuwe-chatscherm alleen met een prompt; die staat dan klaar in het invoerveld (niet verstuurd).
export const t3NewThreadLink = () => `t3code://new?prompt=${encodeURIComponent(process.env.PIXEL_T3_PROMPT || 'Hoi')}`;
export const T3_APP_ID = 'com.t3tools.T3Code';
export const t3ThreadLink = (threadId) => `t3code://threads/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`;

let db = null;
if (fs.existsSync(DB_FILE)) {
  try {
    const { DatabaseSync } = await import('node:sqlite'); // Node 22.5+
    db = new DatabaseSync(DB_FILE, { readOnly: true });
  } catch { db = null; }
}

const QUERY = `
  SELECT t.thread_id AS threadId, t.title, t.updated_at AS updatedAt, t.archived_at AS archivedAt, t.deleted_at AS deletedAt,
         json_extract(t.payload_json, '$.settledOverride') AS settledOverride
  FROM orchestration_v2_projection_provider_threads p
  JOIN orchestration_v2_projection_threads t ON t.thread_id = p.thread_id
  WHERE json_extract(p.payload_json, '$.nativeThreadRef.nativeId') = ?
  ORDER BY t.updated_at DESC LIMIT 1`;
let stmt = null;
const cache = new Map(); // sessionId -> { at, value }

// { threadId, title, settled, updatedAt (ms) } voor de T3-chat van deze Claude-sessie, of null.
export function t3Thread(sessionId) {
  if (!db) return null;
  const hit = cache.get(sessionId);
  if (hit && Date.now() - hit.at < 5000) return hit.value;
  let value = null;
  try {
    stmt ||= db.prepare(QUERY);
    const row = stmt.get(sessionId);
    if (row) value = {
      threadId: row.threadId,
      title: row.title,
      settled: row.settledOverride === 'settled' || !!row.archivedAt || !!row.deletedAt,
      updatedAt: Date.parse(row.updatedAt) || 0,
    };
  } catch { value = null; } // ander schema (nieuwe T3-versie): gewoon geen koppeling
  cache.set(sessionId, { at: Date.now(), value });
  return value;
}
