// 扩展模块：心跳与窗口上限、IP 变动风控、审计哈希链、CSV 导出、解锁
// 由 Loomy 在 hwdemtv/hw-license-center (MIT) 基础上新增，遵循原许可证。
import { Hono } from 'hono';
import { Env } from '../types';

type Ctx = any;

async function sha256(s: string): Promise<string> {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function cfgVal(c: Ctx, key: string, def: string): Promise<string> {
    try {
        const row = await c.env.DB.prepare('SELECT value FROM SystemConfig WHERE key = ?').bind(key).first();
        return (row && row.value !== null && row.value !== undefined && row.value !== '') ? String(row.value) : def;
    } catch (_) { return def; }
}

async function cfgInt(c: Ctx, key: string, def: number): Promise<number> {
    const v = parseInt(await cfgVal(c, key, String(def)));
    return isNaN(v) ? def : v;
}

function clientIp(c: Ctx): string {
    const xff = c.req.header('x-forwarded-for') || '';
    const ip = xff ? xff.split(',')[0].trim() : (c.req.header('cf-connecting-ip') || '0.0.0.0');
    return ip;
}

function ipPrefix(ip: string): string {
    if (ip.includes(':')) return ip.split(':').slice(0, 3).join(':');
    const p = ip.split('.');
    return p.length === 4 ? p.slice(0, 2).join('.') : ip;
}

export async function audit(c: Ctx, actor: string, action: string, target: string | null, detail: any) {
    try {
        const last = await c.env.DB.prepare('SELECT hash FROM AuditLogs ORDER BY id DESC LIMIT 1').first();
        const prev = (last && last.hash) ? String(last.hash) : '';
        const now = Math.floor(Date.now() / 1000);
        const detailStr = JSON.stringify(detail || {});
        const h = await sha256([prev, actor, action, target || '', detailStr, String(now)].join('|'));
        await c.env.DB.prepare(
            'INSERT INTO AuditLogs (actor, action, target, detail, ip, created_at, prev_hash, hash) VALUES (?,?,?,?,?,?,?,?)'
        ).bind(actor, action, target, detailStr, clientIp(c), now, prev, h).run();
    } catch (e) {
        console.error('[AUDIT_FAIL]', e);
    }
}// ---------- 客户端侧：心跳 + IP 风控 ----------
export const clientExt = new Hono<{ Bindings: Env }>();

clientExt.post('/heartbeat', async (c) => {
    let body: any = {};
    try { body = await c.req.json(); } catch (_) {}
    const licenseKey = body.license_key;
    const deviceId = body.device_id;
    const windowCount = Number(body.window_count || 0);
    if (!licenseKey || !deviceId) {
        return c.json({ success: false, msg: '缺少激活码或设备标识', code: 'BAD_REQUEST' }, 400);
    }
    const lic = await c.env.DB.prepare('SELECT * FROM Licenses WHERE license_key = ?').bind(licenseKey).first();
    if (!lic) return c.json({ success: false, msg: '激活码无效', code: 'CARD_NOT_FOUND' }, 404);
    if (lic.status === 'revoked') {
        return c.json({ success: false, msg: '此激活码已被官方停用', code: 'CARD_DISABLED' }, 403);
    }
    if (lic.ip_lock_reason) {
        return c.json({ success: false, msg: '账号已被锁定：' + lic.ip_lock_reason + '，请联系管理员解锁', code: 'CARD_LOCKED' }, 403);
    }
    const dev = await c.env.DB.prepare('SELECT * FROM Devices WHERE license_key = ? AND device_id = ?').bind(licenseKey, deviceId).first();
    if (!dev) {
        return c.json({ success: false, msg: '该设备未绑定此激活码，请重新激活', code: 'DEVICE_UNBOUND' }, 403);
    }
    const sub = await c.env.DB.prepare('SELECT expires_at FROM Subscriptions WHERE license_key = ? ORDER BY expires_at DESC LIMIT 1').bind(licenseKey).first();
    let daysLeft: number | null = null;
    if (sub && sub.expires_at) {
        const ms = new Date(sub.expires_at).getTime() - Date.now();
        if (ms <= 0) return c.json({ success: false, msg: '授权已到期，请续期', code: 'EXPIRED' }, 403);
        daysLeft = Math.floor(ms / 86400000);
    }

    // IP 变动风控
    const ip = clientIp(c);
    const prefix = ipPrefix(ip);
    const windowHours = await cfgInt(c, 'ip_window_hours', 24);
    const maxPrefixes = await cfgInt(c, 'ip_max_prefixes', 3);
    const autoLock = await cfgVal(c, 'auto_lock_enabled', '1');
    const whitelist = (await cfgVal(c, 'ip_whitelist', '')).split(',').map(s => s.trim()).filter(Boolean);
    let locked = false;
    let reason = '';
    try {
        if (!whitelist.some(w => ip.startsWith(w) || prefix.startsWith(w))) {
            const nowSec = Math.floor(Date.now() / 1000);
            await c.env.DB.prepare('INSERT INTO IpObservations (license_key, ip_prefix, seen_at) VALUES (?,?,?)').bind(licenseKey, prefix, nowSec).run();
            await c.env.DB.prepare('DELETE FROM IpObservations WHERE license_key = ? AND seen_at < ?').bind(licenseKey, nowSec - windowHours * 3600).run();
            const row = await c.env.DB.prepare('SELECT COUNT(DISTINCT ip_prefix) as n FROM IpObservations WHERE license_key = ?').bind(licenseKey).first();
            const distinct = (row && row.n) ? Number(row.n) : 0;
            if (distinct > maxPrefixes && autoLock === '1') {
                locked = true;
                reason = 'ip_shift(' + distinct + ' 个网段/' + windowHours + 'h)';
                await c.env.DB.prepare('UPDATE Licenses SET ip_lock_reason = ?, risk_level = 3 WHERE license_key = ?').bind(reason, licenseKey).run();
                await audit(c, 'system', 'card.lock', licenseKey, { kind: 'ip_shift', prefixes: distinct, ip: ip });
            }
            await c.env.DB.prepare('UPDATE Licenses SET last_ip_prefix = ?, ip_prefixes = ? WHERE license_key = ?').bind(prefix, String(distinct), licenseKey).run();
        }
    } catch (e) {
        console.error('[IP_RISK_FAIL]', e);
    }
    if (locked) {
        return c.json({ success: false, msg: '检测到登录 IP 大幅变动，账号已自动锁定，请联系管理员解锁', code: 'CARD_LOCKED' }, 403);
    }

    const maxWindows = lic.max_windows ? Number(lic.max_windows) : await cfgInt(c, 'max_windows_per_pc', 200);
    const warnings: string[] = [];
    if (windowCount > maxWindows) {
        warnings.push('当前窗口数 ' + windowCount + ' 超过单机上限 ' + maxWindows + ', 请关闭多余窗口');
    }
    await c.env.DB.prepare('UPDATE Licenses SET window_last = ? WHERE license_key = ?').bind(windowCount, licenseKey).run();
    await c.env.DB.prepare('UPDATE Devices SET last_active = CURRENT_TIMESTAMP WHERE license_key = ? AND device_id = ?').bind(licenseKey, deviceId).run();
    return c.json({
        success: true, msg: 'OK',
        status: lic.status,
        expires_at: sub ? sub.expires_at : null,
        days_left: daysLeft,
        max_windows: maxWindows,
        window_count: windowCount,
        warnings,
        server_time: new Date().toISOString()
    });
});// ---------- 管理侧：导出 / 审计 / 解锁 ----------
export const adminExt = new Hono<{ Bindings: Env }>();

adminExt.get('/licenses/export', async (c) => {
    const { results } = await c.env.DB.prepare(`
        SELECT l.license_key, l.product_id, l.user_name, l.status, l.max_devices, l.max_windows,
               l.risk_level, l.ip_lock_reason, l.ip_prefixes,
               l.created_at, l.activated_at,
               (SELECT expires_at FROM Subscriptions s WHERE s.license_key = l.license_key ORDER BY expires_at DESC LIMIT 1) AS expires_at,
               (SELECT COUNT(*) FROM Devices d WHERE d.license_key = l.license_key) AS device_count
        FROM Licenses l ORDER BY l.created_at DESC`).all();
    const head = ['卡密', '产品', '绑定用户', '状态', '最大设备数', '单机窗口上限', '风控等级', '锁定原因', 'IP网段数', '创建时间', '激活时间', '到期时间', '已绑定设备'];
    const esc = (v: any) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
    const lines = [head.map(esc).join(',')];
    for (const r of (results || [])) {
        lines.push([r.license_key, r.product_id, r.user_name, r.status, r.max_devices, r.max_windows,
                    r.risk_level, r.ip_lock_reason, r.ip_prefixes, r.created_at, r.activated_at, r.expires_at, r.device_count].map(esc).join(','));
    }
    await audit(c, 'admin', 'cards.export', null, { count: (results || []).length });
    return new Response('\uFEFF' + lines.join('\r\n'), {
        headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="licenses.csv"'
        }
    });
});

adminExt.get('/audit', async (c) => {
    const limit = Math.min(parseInt(c.req.query('limit') || '200'), 1000);
    const { results } = await c.env.DB.prepare('SELECT * FROM AuditLogs ORDER BY id DESC LIMIT ?').bind(limit).all();
    return c.json({ success: true, items: results || [] });
});

adminExt.get('/audit/verify', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT * FROM AuditLogs ORDER BY id ASC').all();
    let prev = '';
    let bad: number | null = null;
    for (const r of (results || [])) {
        if ((r.prev_hash || '') !== prev) { bad = r.id; break; }
        const expect = await sha256([prev, r.actor, r.action, r.target || '', r.detail || '{}', String(r.created_at)].join('|'));
        if (expect !== r.hash) { bad = r.id; break; }
        prev = r.hash;
    }
    return c.json({ success: bad === null, entries: (results || []).length, first_bad_id: bad });
});

adminExt.post('/licenses/:key/unlock', async (c) => {
    const key = c.req.param('key');
    const body: any = await c.req.json().catch(() => ({}));
    const lic = await c.env.DB.prepare('SELECT * FROM Licenses WHERE license_key = ?').bind(key).first();
    if (!lic) return c.json({ success: false, msg: '激活码不存在' }, 404);
    await c.env.DB.prepare('UPDATE Licenses SET ip_lock_reason = NULL, risk_level = 0 WHERE license_key = ?').bind(key).run();
    if (body.rebind || body.clear_devices) {
        await c.env.DB.prepare('DELETE FROM Devices WHERE license_key = ?').bind(key).run();
    }
    await c.env.DB.prepare('DELETE FROM IpObservations WHERE license_key = ?').bind(key).run();
    await audit(c, 'admin', 'card.unlock', key, { rebind: !!body.rebind, note: body.note || '' });
    return c.json({ success: true, msg: '已解锁', rebind: !!body.rebind });
});

adminExt.get('/licenses/:key/detail', async (c) => {
    const key = c.req.param('key');
    const lic = await c.env.DB.prepare('SELECT * FROM Licenses WHERE license_key = ?').bind(key).first();
    if (!lic) return c.json({ success: false, msg: '激活码不存在' }, 404);
    const devices = await c.env.DB.prepare('SELECT * FROM Devices WHERE license_key = ?').bind(key).all();
    const subs = await c.env.DB.prepare('SELECT * FROM Subscriptions WHERE license_key = ?').bind(key).all();
    const ips = await c.env.DB.prepare('SELECT ip_prefix, seen_at FROM IpObservations WHERE license_key = ? ORDER BY id DESC LIMIT 50').bind(key).all();
    return c.json({ success: true, license: lic, devices: devices.results || [], subscriptions: subs.results || [], ip_logs: ips.results || [] });
});