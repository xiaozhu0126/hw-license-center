import { serve } from '@hono/node-server';
import app from './app';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

dotenv.config();

const port = process.env.PORT ? parseInt(process.env.PORT) : 3000;
const dbPath = process.env.DATABASE_PATH || '.wrangler/state/v3/d1/miniflare-D1DatabaseObject/db.sqlite';

// 首启自动建表 + 增量迁移（本项目原生 Node 模式原本不做初始化）
const MIGRATIONS = [
    "ALTER TABLE Licenses ADD COLUMN ip_lock_reason TEXT DEFAULT NULL",
    "ALTER TABLE Licenses ADD COLUMN max_windows INTEGER DEFAULT NULL",
    "ALTER TABLE Licenses ADD COLUMN last_ip_prefix TEXT DEFAULT NULL",
    "ALTER TABLE Licenses ADD COLUMN ip_prefixes TEXT DEFAULT NULL",
    "ALTER TABLE Licenses ADD COLUMN window_last INTEGER DEFAULT 0",
    "ALTER TABLE Licenses ADD COLUMN max_windows_last_reset TEXT DEFAULT NULL",
    `CREATE TABLE IF NOT EXISTS IpObservations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        license_key TEXT NOT NULL,
        ip_prefix TEXT NOT NULL,
        seen_at INTEGER NOT NULL
    )`,
    "CREATE INDEX IF NOT EXISTS idx_ipobs_key ON IpObservations(license_key)",
    `CREATE TABLE IF NOT EXISTS AuditLogs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT,
        detail TEXT,
        ip TEXT,
        created_at INTEGER NOT NULL,
        prev_hash TEXT,
        hash TEXT
    )`,
];

async function bootstrapDb() {
    try {
        const dir = path.dirname(dbPath);
        if (dir && dir !== '.') fs.mkdirSync(dir, { recursive: true });
        const mod: any = await import('better-sqlite3');
        const Database = mod.default || mod;
        const db = new Database(dbPath);
        db.pragma('journal_mode = WAL');
        db.pragma('busy_timeout = 5000');
        const schemaPath = path.join(process.cwd(), 'schema.sql');
        if (fs.existsSync(schemaPath)) {
            db.exec(fs.readFileSync(schemaPath, 'utf8'));
            console.log('[BOOT] schema.sql applied');
        } else {
            console.warn('[BOOT] schema.sql not found at', schemaPath);
        }
        for (const m of MIGRATIONS) {
            try { db.exec(m); } catch (_) { /* 已存在则忽略 */ }
        }
        db.close();
        console.log('[BOOT] DB ready:', dbPath);
    } catch (e) {
        console.error('[BOOT] DB init failed:', e);
    }
}

bootstrapDb().then(() => {
    console.log('Starting License Center on Node.js: http://0.0.0.0:' + port);
    serve({ fetch: app.fetch, port });
});
