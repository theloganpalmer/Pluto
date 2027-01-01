import crypto from 'node:crypto';
import { db } from '../utils/database/wrapper.js';

const SECRET = process.env.VERIFICATION_OAUTH_SECRET || '';
const DASHBOARD_HOST = process.env.DASHBOARD_URL || process.env.RAILWAY_SERVICE_PLUTO_DASHBOARD_URL || 'https://useplutobot.xyz';
const DASHBOARD_URL = (/^https?:\\/\\//i.test(DASHBOARD_HOST) ? DASHBOARD_HOST : 'https://' + DASHBOARD_HOST).replace(/\\/$/, '');
const STATE_TTL_SECONDS = 600;

export async function getRobloxLinkByDiscordId(discordId) {
  return db.get('pluto:roblox-link:discord:' + String(discordId), null);
}

export async function createRobloxAuthorizationUrl(guildId, discordId) {
  if (!DASHBOARD_URL || SECRET.length < 32) {
    throw new Error('Roblox OAuth is not configured on Pluto.');
  }

  const nonce = crypto.randomBytes(24).toString('hex');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const expiresAt = Date.now() + STATE_TTL_SECONDS * 1000;
  const payload = Buffer.from(JSON.stringify({
    guildId: String(guildId),
    userId: String(discordId),
    nonce,
    expiresAt,
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

  await db.set('temp:pluto_roblox_state:' + nonce, {
    guildId: String(guildId),
    userId: String(discordId),
    verifier,
    challenge,
    expiresAt,
  }, STATE_TTL_SECONDS);

  return DASHBOARD_URL + '/roblox/start?state=' + encodeURIComponent(payload + '.' + signature);
}
