import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdir } from 'node:fs/promises';
import { db } from '../src/utils/database/wrapper.js';

const app = express();
const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const CLIENT_ID = process.env.CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
const BOT_TOKEN = process.env.DISCORD_TOKEN || process.env.TOKEN;
const SECRET = process.env.DASHBOARD_SESSION_SECRET;
const BASE_URL = (process.env.DASHBOARD_URL || '').replace(/\/$/, '');
const API = 'https://discord.com/api/v10';
const COOKIE = 'pluto_dashboard_session';
const SESSION_TTL = 30 * 24 * 60 * 60;

if (!CLIENT_ID || !CLIENT_SECRET || !BOT_TOKEN || !SECRET || SECRET.length < 32 || !BASE_URL) {
  console.error('Missing dashboard configuration. Set CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_TOKEN, DASHBOARD_SESSION_SECRET (32+ chars), and DASHBOARD_URL.');
  process.exit(1);
}
await db.initialize();
if (!db.isAvailable()) {
  console.error('Dashboard cannot start: PostgreSQL is unavailable.');
  process.exit(1);
}
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  if (req.headers['x-forwarded-proto'] && req.headers['x-forwarded-proto'] !== 'https') {
    return res.redirect(308, 'https://' + req.headers.host + req.originalUrl);
  }
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(root, 'public'), { etag: false, lastModified: false, maxAge: 0, setHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
} }));

const sign = value => crypto.createHmac('sha256', SECRET).update(value).digest('base64url');
const equal = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(part => {
    const i = part.indexOf('=');
    return i < 0 ? ['', ''] : [part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim())];
  }).filter(pair => pair[0]));
}
function readSessionId(req) {
  const parts = (cookies(req)[COOKIE] || '').split('.');
  if (parts.length !== 2 || !equal(sign(parts[0]), parts[1]) || !/^[a-f0-9]{64}$/.test(parts[0])) return null;
  return parts[0];
}
function setSession(res, id) {
  res.cookie(COOKIE, id + '.' + sign(id), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SESSION_TTL * 1000 });
}
async function session(req) {
  const id = readSessionId(req);
  if (!id) return null;
  const data = await db.get('temp:pluto_dashboard_session:' + id, null);
  if (!data) return null;
  return { id, ...data };
}
async function requireSession(req, res, next) {
  try {
    const existing = await session(req);
    if (!existing) return res.status(401).json({ error: 'Your Discord session is no longer available. Please sign in again.' });
    req.session = await freshSession(existing);
    setSession(res, req.session.id);
    next();
  } catch { res.status(500).json({ error: 'Could not load your session.' }); }
}
async function discord(pathname, options) {
  const response = await fetch(API + pathname, options || {});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || ('Discord API error ' + response.status));
  return body;
}
async function freshSession(value) {
  if (value.expiresAt > Date.now() + 60000) {
    await db.set('temp:pluto_dashboard_session:' + value.id, { user: value.user, accessToken: value.accessToken, refreshToken: value.refreshToken, expiresAt: value.expiresAt }, SESSION_TTL);
    return value;
  }
  if (!value.refreshToken) throw new Error('Your Discord session expired. Please sign in again.');
  const form = new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: value.refreshToken });
  const token = await discord('/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  const updated = { user: value.user, accessToken: token.access_token, refreshToken: token.refresh_token || value.refreshToken, expiresAt: Date.now() + Number(token.expires_in || 604800) * 1000 };
  await db.set('temp:pluto_dashboard_session:' + value.id, updated, SESSION_TTL);
  return { id: value.id, ...updated };
}
async function authorizedGuilds(value) {
  const active = await freshSession(value);
  const userGuilds = await discord('/users/@me/guilds', { headers: { Authorization: 'Bearer ' + active.accessToken } });
  const candidates = userGuilds.filter(g => {
    const p = BigInt(g.permissions || '0');
    return g.owner || (p & 8n) === 8n || (p & 32n) === 32n;
  });
  const available = [];
  for (let index = 0; index < candidates.length; index += 5) {
    const batch = candidates.slice(index, index + 5);
    const checked = await Promise.all(batch.map(async guild => {
      try {
        await discord('/guilds/' + guild.id, { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
        return guild;
      } catch { return null; }
    }));
    available.push(...checked.filter(Boolean));
  }
  return available.map(g => ({ id: g.id, name: g.name, icon: g.icon }));
}
async function authorizeGuild(req, res, next) {
  try {
    const guilds = await authorizedGuilds(req.session);
    req.guild = guilds.find(g => g.id === req.params.guildId);
    if (!req.guild) return res.status(403).json({ error: 'You need Manage Server permission, and Pluto must be in that server.' });
    next();
  } catch (error) { res.status(401).json({ error: error.message }); }
}
function avatar(user) {
  if (user.avatar) return 'https://cdn.discordapp.com/avatars/' + user.id + '/' + user.avatar + '.png?size=128';
  return 'https://cdn.discordapp.com/embed/avatars/' + (Number(BigInt(user.id) >> 22n) % 6) + '.png';
}

app.get('/auth/login', (_req, res) => {
  const state = crypto.randomBytes(24).toString('hex');
  res.cookie('pluto_dashboard_oauth_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 300000 });
  const query = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: BASE_URL + '/auth/callback', response_type: 'code', scope: 'identify guilds', state });
  res.redirect('https://discord.com/oauth2/authorize?' + query);
});
app.get('/auth/callback', async (req, res) => {
  try {
    const stateCookie = cookies(req).pluto_dashboard_oauth_state || '';
    if (!req.query.code || !req.query.state || !equal(req.query.state, stateCookie)) return res.status(400).send('Discord sign-in could not be verified. Please try again.');
    const form = new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'authorization_code', code: String(req.query.code), redirect_uri: BASE_URL + '/auth/callback' });
    const token = await discord('/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    const user = await discord('/users/@me', { headers: { Authorization: 'Bearer ' + token.access_token } });
    const id = crypto.randomBytes(32).toString('hex');
    const data = { user: { id: user.id, username: user.username, global_name: user.global_name, avatar: user.avatar }, accessToken: token.access_token, refreshToken: token.refresh_token, expiresAt: Date.now() + Number(token.expires_in || 604800) * 1000 };
    await db.set('temp:pluto_dashboard_session:' + id, data, SESSION_TTL);
    setSession(res, id);
    res.clearCookie('pluto_dashboard_oauth_state', { path: '/' });
    res.redirect('/');
  } catch (error) { console.error('Discord OAuth failed:', error.message); res.status(500).send('Discord sign-in failed. Please try again.'); }
});
app.post('/auth/logout', requireSession, async (req, res) => {
  await db.delete('temp:pluto_dashboard_session:' + req.session.id);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});
app.get('/api/me', requireSession, async (req, res) => {
  try {
    const guilds = await authorizedGuilds(req.session);
    res.json({ user: { ...req.session.user, avatarUrl: avatar(req.session.user) }, guilds });
  } catch (error) { res.status(401).json({ error: error.message }); }
});
async function commands() {
  const directory = path.resolve(root, '../src/commands');
  const { isCommandCategoryEnabled } = await import('../src/config/bot.js');
  const allowed = new Set([
    'addrole', 'afk', 'avatar', 'ban', 'botrestart', 'cases', 'christmas', 'clean',
    'dadjoke', 'deleterole', 'dm', 'dog', 'flip', 'ignorerole', 'joinrole', 'kick',
    'lock', 'logging', 'massban', 'masskick', 'modconfig', 'modlogs', 'nickname',
    'ping', 'poll', 'prefix', 'purge', 'removerole', 'review', 'role', 'roll', 'say', 'ticket',
    'serverinfo', 'slowmode', 'softban', 'timeout', 'unban', 'unlock', 'untimeout',
    'uptime', 'usernotes', 'warn', 'warnings', 'whois'
  ]);
  const extras = new Set(['avatar', 'flip', 'ping', 'roll', 'serverinfo', 'uptime']);
  const found = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name !== 'modules') await walk(path.join(dir, entry.name));
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
      const full = path.join(dir, entry.name);
      const name = path.basename(entry.name, '.js').toLowerCase();
      if (!allowed.has(name)) continue;
      const category = path.basename(path.dirname(full));
      if (!extras.has(name) && !isCommandCategoryEnabled(category)) continue;
      try {
        const mod = await import('file://' + full);
        const command = mod.default || mod;
        if (!command.data || typeof command.data.toJSON !== 'function' || typeof command.execute !== 'function' || command.supportServerOnly) continue;
        const data = command.data.toJSON();
        found.push({
          name: data.name,
          description: data.description || '',
          category: extras.has(name) ? 'Moderation' : category,
          options: (data.options || []).map(o => ({
            name: o.name,
            description: o.description || '',
            options: (o.options || []).map(s => s.name)
          }))
        });
      } catch (error) {
        console.warn('Command catalogue skipped ' + full + ': ' + error.message);
      }
    }
  }
  await walk(directory);
  return found.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}
let commandCache;
app.get('/api/commands', requireSession, async (_req, res) => {
  commandCache ||= await commands();
  res.json({ commands: commandCache });
});
app.get('/api/guilds/:guildId/data', requireSession, authorizeGuild, async (req, res) => {
  try {
    const id = req.guild.id;
    const values = await Promise.all([
      db.get('guild:' + id + ':config', {}),
      db.get('moderation_cases_list_' + id, [])
    ]);
    const config = values[0] || {};
    const cases = Array.isArray(values[1]) ? values[1] : [];
    cases.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ guild: req.guild, config, moderationCases: cases.slice(0, 100), stats: { moderationCases: cases.length } });
  } catch (error) { console.error('Dashboard data error:', error.message); res.status(500).json({ error: 'Could not load server data.' }); }
});
app.put('/api/guilds/:guildId/settings', requireSession, authorizeGuild, async (req, res) => {
  try {
    const id = req.guild.id;
    const current = await db.get('guild:' + id + ':config', {}) || {};
    const next = { ...current };
    if (typeof req.body.moderationDms === 'boolean') next.moderationDms = req.body.moderationDms;
    if (typeof req.body.prefix === 'string' && req.body.prefix.length > 0 && req.body.prefix.length <= 5 && !/\s/.test(req.body.prefix)) next.prefix = req.body.prefix;
    if (typeof req.body.loggingEnabled === 'boolean') next.logging = { ...(current.logging || {}), enabled: req.body.loggingEnabled };
    if (req.body.auditChannelId === null || (typeof req.body.auditChannelId === 'string' && /^\d{17,20}$/.test(req.body.auditChannelId))) {
      const logging = next.logging || current.logging || {};
      next.logging = { ...logging, channels: { ...(logging.channels || {}), audit: req.body.auditChannelId } };
    }
    await db.set('guild:' + id + ':config', next);
    res.json({ ok: true });
  } catch (error) { console.error('Settings save failed:', error.message); res.status(400).json({ error: 'Settings could not be saved. Please check the values.' }); }
});
app.get('/api/guilds/:guildId/channels', requireSession, authorizeGuild, async (req, res) => {
  try {
    const channels = await discord('/guilds/' + req.guild.id + '/channels', { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
    res.json({ channels: channels.filter(c => c.type === 0).map(c => ({ id: c.id, name: c.name })) });
  } catch { res.status(502).json({ error: 'Could not load Discord channels.' }); }
});
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get(/.*/, (_req, res) => res.sendFile(path.join(root, 'public', 'index.html')));
app.listen(PORT, '0.0.0.0', () => console.log('Pluto Dashboard listening on port ' + PORT));
