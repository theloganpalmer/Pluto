import crypto from 'node:crypto';
import { db } from '../utils/database/wrapper.js';

const SECRET = process.env.VERIFICATION_OAUTH_SECRET || '';
const CLIENT_ID = process.env.ROBLOX_CLIENT_ID || '';
const REDIRECT_URI = process.env.ROBLOX_REDIRECT_URI || 'https://useplutobot.xyz/roblox/callback';
const STATE_TTL_SECONDS = 600;

export function getRobloxRedirectUri() {
  return REDIRECT_URI;
}

export async function getRobloxLinkByDiscordId(discordId) {
  return db.get('pluto:roblox-link:discord:' + String(discordId), null);
}

export async function createRobloxAuthorizationUrl(guildId, discordId) {
  if (!CLIENT_ID || !process.env.ROBLOX_CLIENT_SECRET || SECRET.length < 32) {
    throw new Error('Roblox OAuth is not configured on Pluto Dashboard.');
  }
  if (!/^https:\/\//i.test(REDIRECT_URI)) {
    throw new Error('ROBLOX_REDIRECT_URI must be an HTTPS URL.');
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
    expiresAt,
  }, STATE_TTL_SECONDS);

  const query = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'openid profile',
    state: payload + '.' + signature,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return 'https://apis.roblox.com/oauth/v1/authorize?' + query.toString();
}
