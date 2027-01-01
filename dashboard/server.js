import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdir } from 'node:fs/promises';
import { db } from '../src/utils/database/wrapper.js';
import { WarningService } from '../src/services/moderation/warningService.js';
import { registerRobloxManagementRoutes } from './roblox-management.js';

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
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const secureRequest = req.secure || forwardedProto === 'https';
  if (req.path !== '/health' && !secureRequest) return res.redirect(308, 'https://' + req.headers.host + req.originalUrl);
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.discordapp.com https://media.discordapp.net data:; connect-src 'self' https://discord.com; base-uri 'self'; frame-ancestors 'none'; form-action 'self' https://discord.com; upgrade-insecure-requests");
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

let plutoLogoCache = null;
async function getPlutoLogoUrl() {
  if (plutoLogoCache && plutoLogoCache.expiresAt > Date.now()) return plutoLogoCache.url;
  const botUser = await discord('/users/@me', { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
  const avatarUrl = botUser.avatar
    ? 'https://cdn.discordapp.com/avatars/' + botUser.id + '/' + botUser.avatar + '.png?size=256'
    : 'https://cdn.discordapp.com/embed/avatars/' + (Number(BigInt(botUser.id) >> 22n) % 6) + '.png';
  plutoLogoCache = { url: avatarUrl, expiresAt: Date.now() + 5 * 60 * 1000 };
  return avatarUrl;
}
app.get('/branding/logo', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.redirect(302, await getPlutoLogoUrl());
  } catch (error) {
    console.error('Could not resolve Pluto logo from Discord:', error.message);
    return res.status(503).send('Pluto logo temporarily unavailable.');
  }
});
const sessionRefreshes = new Map();
async function freshSession(value) {
  if (value.expiresAt > Date.now() + 60000) {
    await db.set('temp:pluto_dashboard_session:' + value.id, { user: value.user, accessToken: value.accessToken, refreshToken: value.refreshToken, expiresAt: value.expiresAt }, SESSION_TTL);
    return value;
  }
  if (sessionRefreshes.has(value.id)) return sessionRefreshes.get(value.id);
  const refreshTask = (async () => {
  if (!value.refreshToken) throw new Error('Your Discord session expired. Please sign in again.');
  const form = new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: value.refreshToken });
  const token = await discord('/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
  const updated = { user: value.user, accessToken: token.access_token, refreshToken: token.refresh_token || value.refreshToken, expiresAt: Date.now() + Number(token.expires_in || 604800) * 1000 };
  await db.set('temp:pluto_dashboard_session:' + value.id, updated, SESSION_TTL);
  return { id: value.id, ...updated };
  })();
  sessionRefreshes.set(value.id, refreshTask);
  try { return await refreshTask; } finally { sessionRefreshes.delete(value.id); }
}
const guildAuthorizationCache = new Map();
async function authorizedGuilds(active) {
  const cached = guildAuthorizationCache.get(active.user.id);
  if (cached && cached.expiresAt > Date.now()) return cached.guilds;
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
  const result = available.map(g => ({ id: g.id, name: g.name, icon: g.icon, permissions: g.permissions, owner: g.owner }));
  guildAuthorizationCache.set(active.user.id, { guilds: result, expiresAt: Date.now() + 60000 });
  return result;
}
async function authorizeGuild(req, res, next) {
  try {
    const guilds = await authorizedGuilds(req.session);
    req.guild = guilds.find(g => g.id === req.params.guildId);
    if (!req.guild) return res.status(403).json({ error: 'You need Manage Server permission, and Pluto must be in that server.' });
    next();
  } catch (error) { console.error('Guild authorization lookup failed:', error.message); res.status(503).json({ error: 'Discord could not verify server access right now. Please try again in a moment.' }); }
}
function avatar(user) {
  if (user.avatar) return 'https://cdn.discordapp.com/avatars/' + user.id + '/' + user.avatar + '.png?size=128';
  return 'https://cdn.discordapp.com/embed/avatars/' + (Number(BigInt(user.id) >> 22n) % 6) + '.png';
}


const VERIFY_SECRET = process.env.VERIFICATION_OAUTH_SECRET || '';
function verificationState(raw) {
 const p=String(raw||'').split('.');
 if(p.length!==2){console.warn('[verification] rejected state: malformed token');return null;}
 if(VERIFY_SECRET.length<32){console.error('[verification] rejected state: dashboard secret is missing or too short');return null;}
 const sig=crypto.createHmac('sha256',VERIFY_SECRET).update(p[0]).digest('base64url');
 if(!equal(sig,p[1])){console.error('[verification] rejected state: HMAC mismatch. Check VERIFICATION_OAUTH_SECRET is identical on Pluto and Pluto Dashboard.');return null;}
 try {
  const s=JSON.parse(Buffer.from(p[0],'base64url').toString());
  if(!/^\d{17,20}$/.test(s.guildId)||!/^\d{17,20}$/.test(s.userId)||! /^[a-f0-9]{48}$/.test(s.nonce)){console.warn('[verification] rejected state: invalid payload fields');return null;}
  if(!Number.isFinite(Number(s.expiresAt))||Number(s.expiresAt)<Date.now()){console.warn('[verification] rejected state: token expired');return null;}
  if(Number(s.expiresAt)>Date.now()+660000){console.warn('[verification] rejected state: expiry is too far in the future');return null;}
  return s;
 } catch(error){console.warn('[verification] rejected state: payload decode failed');return null;}
}
function verificationPage(title,message,success=false){const safe=String(message).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f8f6fb"><title>Pluto Verification</title></head><body style="margin:0;background:radial-gradient(ellipse at 18% 15%,#eee5fb 0,transparent 38%),radial-gradient(ellipse at 88% 85%,#f3eaf8 0,transparent 34%),#faf8fc;color:#292238;font:16px DM Sans,Inter,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;display:grid;min-height:100vh;place-items:center;padding:24px;box-sizing:border-box"><main style="width:min(460px,100%);box-sizing:border-box;padding:44px 38px 36px;border:1px solid #eee8f4;border-radius:25px;background:rgba(255,255,255,.94);box-shadow:0 28px 90px rgba(48,31,69,.09);text-align:center"><div style="width:76px;height:76px;margin:0 auto 24px;display:grid;place-items:center;border-radius:22px;background:#f0eafa;overflow:hidden;box-shadow:0 8px 24px rgba(92,65,132,.10)"><img src="/branding/logo" alt="Pluto" style="width:100%;height:100%;object-fit:cover"></div><p style="margin:0 0 10px;color:#9a8eaa;font-size:10px;font-weight:700;letter-spacing:2px">PLUTO VERIFICATION</p><h1 style="margin:0;color:#292238;font:800 30px Manrope,Inter,sans-serif;letter-spacing:-1px">'+title+'</h1><p style="margin:16px 0 0;color:#827b91;line-height:1.8;font-size:14px">'+safe+'</p><p style="margin:28px 0 0;padding-top:18px;border-top:1px solid #ebe6f2;color:#a39aaa;font-size:10px;letter-spacing:1px">SECURE DISCORD VERIFICATION</p></main></body></html>';}
app.get('/verify/start',async(req,res)=>{
 const s=verificationState(req.query.state);if(!s)return res.status(400).send(verificationPage('Link expired','Return to Discord and click Verify again.'));
 try{const saved=await db.get('temp:pluto_verification_state:'+s.nonce,null);if(!saved||saved.userId!==s.userId||saved.guildId!==s.guildId||saved.expiresAt<Date.now())return res.status(400).send(verificationPage('Link unavailable','This link was already used or has expired. Return to Discord and request a fresh link.'));
 const cfg=await db.get('guild:'+s.guildId+':config',{}),v=cfg?.verification;
 const panel=s.panelId?(v?.panels||[]).find(item=>item.id===s.panelId&&item.enabled!==false):v;
 if(!v?.enabled||!panel||(panel.mode||v.mode||'general')!=='general'||!/^\d{17,20}$/.test(panel.roleId||v.roleId||''))return res.status(403).send(verificationPage('Verification disabled','This server has not enabled this Discord verification panel.'));
 const q=new URLSearchParams({client_id:CLIENT_ID,redirect_uri:BASE_URL+'/verify/callback',response_type:'code',scope:'identify',state:String(req.query.state)});return res.redirect('https://discord.com/oauth2/authorize?'+q.toString());
 }catch(e){console.error('Verification start failed:',e.message);return res.status(500).send(verificationPage('Could not start','Please try again from Discord.'));}
});
app.get('/verify/callback',async(req,res)=>{
 try{
 const s=verificationState(req.query.state);if(!s||!req.query.code)return res.status(400).send(verificationPage('Verification failed','Invalid authorization response. Start again from Discord.'));
 const key='temp:pluto_verification_state:'+s.nonce,saved=await db.get(key,null);if(!saved||saved.userId!==s.userId||saved.guildId!==s.guildId||saved.expiresAt<Date.now())return res.status(400).send(verificationPage('Link expired','Start verification again from Discord.'));
 await db.delete(key);
 const form=new URLSearchParams({client_id:CLIENT_ID,client_secret:CLIENT_SECRET,grant_type:'authorization_code',code:String(req.query.code),redirect_uri:BASE_URL+'/verify/callback'});
 const token=await discord('/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form});
 const user=await discord('/users/@me',{headers:{Authorization:'Bearer '+token.access_token}});
 if(user.id!==s.userId)return res.status(403).send(verificationPage('Account mismatch','Authorize with the same Discord account that clicked Verify.'));
 const cfg=await db.get('guild:'+s.guildId+':config',{}),v=cfg?.verification;
 const panel=s.panelId?(v?.panels||[]).find(item=>item.id===s.panelId&&item.enabled!==false):v;
 const roleId=panel?.roleId||v?.roleId,logChannelId=panel?.logChannelId||v?.logChannelId;
 if(!v?.enabled||!panel||(panel.mode||v.mode||'general')!=='general'||!/^\d{17,20}$/.test(roleId||''))return res.status(403).send(verificationPage('Unavailable','The server verification configuration changed.'));
 const auth={headers:{Authorization:'Bot '+BOT_TOKEN}};
 const [member,roles,botUser]=await Promise.all([discord('/guilds/'+s.guildId+'/members/'+s.userId,auth),discord('/guilds/'+s.guildId+'/roles',auth),discord('/users/@me',auth)]);
 const botMember=await discord('/guilds/'+s.guildId+'/members/'+botUser.id,auth),role=roles.find(r=>r.id===roleId);
 const botRoles=(botMember.roles||[]).map(id=>roles.find(r=>r.id===id)).filter(Boolean),top=botRoles.sort((a,b)=>b.position-a.position)[0];
 const hasRoleManagement=botRoles.some(r=>{const permissions=BigInt(r.permissions||'0');return (permissions&268435456n)===268435456n||(permissions&8n)===8n;});
 if(!role)throw new Error('The configured Verified role no longer exists. Run /verification setup again and select the correct role.');
 if(role.managed)throw new Error('The configured Verified role is managed by a Discord integration and cannot be assigned by Pluto.');
 if(role.id===s.guildId)throw new Error('The @everyone role cannot be used as the Verified role.');
 if(!top)throw new Error('Pluto has no assignable server role. Reinvite Pluto with the required permissions.');
 if(role.position>=top.position)throw new Error('The Verified role must be positioned below Pluto’s highest role. Move the Verified role below Pluto in Server Settings → Roles.');
 if(!hasRoleManagement)throw new Error('Pluto needs Manage Roles or Administrator permission. Recheck the permissions on Pluto’s server role.');
 const already=(member.roles||[]).includes(role.id);if(!already)await discord('/guilds/'+s.guildId+'/members/'+s.userId+'/roles/'+role.id,{method:'PUT',headers:{Authorization:'Bot '+BOT_TOKEN}});
 const guild=await discord('/guilds/'+s.guildId,auth),username=user.global_name||user.username||'Discord member';
 const dm=await discord('/users/@me/channels',{method:'POST',headers:{Authorization:'Bot '+BOT_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({recipient_id:s.userId})}).catch(e=>{console.warn('Verification DM unavailable:',e.message);return null;});
 if(dm)await discord('/channels/'+dm.id+'/messages',{method:'POST',headers:{Authorization:'Bot '+BOT_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({embeds:[{title:'You are verified!',description:'Your Discord account has been verified in '+guild.name+'. Your verified role has been assigned.',color:0x8b78d6,footer:{text:'Pluto Verification'}}]})}).catch(e=>console.warn('Verification DM failed:',e.message));
 if(logChannelId&&/^\d{17,20}$/.test(logChannelId))await discord('/channels/'+logChannelId+'/messages',{method:'POST',headers:{Authorization:'Bot '+BOT_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({embeds:[{title:'Member Verified',color:0x57f287,fields:[{name:'Member',value:'<@'+s.userId+'> ('+s.userId+')'},{name:'Account',value:String(username).slice(0,100)},{name:'Role Assigned',value:'<@&'+role.id+'>'},{name:'Method',value:'Discord OAuth2'}],timestamp:new Date().toISOString(),footer:{text:'Pluto Verification'}}]})}).catch(e=>console.warn('Verification log failed:',e.message));
 return res.send(verificationPage('You’re verified!',already?'Your account was already verified. Return to Discord.':'Your account is verified and your server role has been assigned. Return to Discord.',true));
 }catch(e){console.error('OAuth2 verification failed:',e.message);return res.status(500).send(verificationPage('Could not complete verification','Please try again from Discord or contact server staff.'));}
});


function robloxVerificationState(raw) {
  const parts = String(raw || '').split('.');
  if (parts.length !== 2 || VERIFY_SECRET.length < 32) return null;
  const signature = crypto.createHmac('sha256', VERIFY_SECRET).update(parts[0]).digest('base64url');
  if (!equal(signature, parts[1])) return null;
  try {
    const state = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!/^\d{17,20}$/.test(state.guildId) || !/^\d{17,20}$/.test(state.userId) ||
        !/^[a-f0-9]{48}$/.test(state.nonce) || !Number.isFinite(Number(state.expiresAt)) ||
        Number(state.expiresAt) < Date.now() || Number(state.expiresAt) > Date.now() + 660000) return null;
    return state;
  } catch { return null; }
}

app.get('/roblox/start', async (req, res) => {
  try {
    const state = robloxVerificationState(req.query.state);
    if (!state) return res.status(400).send(verificationPage('Link expired', 'Return to Discord and run /verify again.'));
    const saved = await db.get('temp:pluto_roblox_state:' + state.nonce, null);
    if (!saved || saved.userId !== state.userId || saved.guildId !== state.guildId ||
        saved.expiresAt < Date.now() || !saved.verifier) {
      return res.status(400).send(verificationPage('Link unavailable', 'This verification link was already used or has expired. Return to Discord and run /verify again.'));
    }
    const cfg = await db.get('guild:' + state.guildId + ':config', {});
    const verification = cfg?.verification;
    const panel = state.panelId ? (verification?.panels || []).find(item => item.id === state.panelId && item.enabled !== false) : verification;
    if (!verification?.enabled || !panel || !['roblox', 'both'].includes(panel.mode || 'general')) {
      return res.status(403).send(verificationPage('Verification unavailable', 'This server is no longer configured for Roblox verification. Return to Discord and contact server staff.'));
    }
    const clientId = process.env.ROBLOX_CLIENT_ID;
    const redirectUri = process.env.ROBLOX_REDIRECT_URI || 'https://useplutobot.xyz/roblox/callback';
    if (!clientId || !process.env.ROBLOX_CLIENT_SECRET) {
      console.error('Roblox OAuth credentials are missing on Pluto Dashboard.');
      return res.status(503).send(verificationPage('Roblox verification unavailable', 'The Roblox connection is temporarily unavailable. Please contact server staff.'));
    }
    const challenge = saved.challenge || crypto.createHash('sha256').update(saved.verifier).digest('base64url');
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid profile',
      state: String(req.query.state),
      nonce: state.nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    return res.redirect('https://apis.roblox.com/oauth/v1/authorize?' + query.toString());
  } catch (error) {
    console.error('Roblox OAuth start failed:', error.message);
    return res.status(500).send(verificationPage('Could not start verification', 'Return to Discord and run /verify again.'));
  }
});

app.get('/roblox/callback', async (req, res) => {
  try {
    if (req.query.error) return res.status(400).send(verificationPage('Roblox authorization cancelled', 'Return to Discord and run /verify again when you are ready.'));
    const state = robloxVerificationState(req.query.state);
    if (!state || !req.query.code) return res.status(400).send(verificationPage('Verification failed', 'The authorization response was invalid. Return to Discord and run /verify again.'));
    const stateKey = 'temp:pluto_roblox_state:' + state.nonce;
    const saved = await db.get(stateKey, null);
    if (!saved || saved.userId !== state.userId || saved.guildId !== state.guildId ||
        saved.expiresAt < Date.now() || !saved.verifier) {
      return res.status(400).send(verificationPage('Link expired', 'This verification link was already used or has expired. Return to Discord and run /verify again.'));
    }
    if (state.flow === 'manage') {
      await db.delete(stateKey);
      const clientId = process.env.ROBLOX_CLIENT_ID;
      const clientSecret = process.env.ROBLOX_CLIENT_SECRET;
      const redirectUri = process.env.ROBLOX_REDIRECT_URI || 'https://useplutobot.xyz/roblox/callback';
      if (!clientId || !clientSecret) throw new Error('Roblox OAuth credentials are not configured.');
      const form = new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code), client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, code_verifier: saved.verifier });
      const tokenResponse = await fetch('https://apis.roblox.com/oauth/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form });
      const token = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !token.access_token) throw new Error('Roblox OAuth token exchange failed: ' + (token.error || tokenResponse.status));
      const profileResponse = await fetch('https://apis.roblox.com/oauth/v1/userinfo', { headers: { Authorization: 'Bearer ' + token.access_token, Accept: 'application/json' } });
      const profile = await profileResponse.json().catch(() => ({}));
      if (!profileResponse.ok || !/^\d{1,20}$/.test(String(profile.sub || ''))) throw new Error('Roblox did not return a valid account identity.');
      const encryptionKey = crypto.scryptSync(VERIFY_SECRET, 'pluto-roblox-group-oauth-v1', 32);
      const encrypt = value => {
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv);
        const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
        return { version: 1, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), data: ciphertext.toString('base64url') };
      };
      const record = {
        guildId: state.guildId, discordUserId: state.userId, robloxUserId: String(profile.sub),
        username: profile.preferred_username || profile.nickname || profile.name || 'Roblox user',
        displayName: profile.name || profile.nickname || profile.preferred_username || 'Roblox user',
        linkedAt: new Date().toISOString(), scopes: ['openid', 'profile', 'group:read', 'group:write'],
        token: encrypt({ accessToken: token.access_token, refreshToken: token.refresh_token || null, expiresAt: Date.now() + Number(token.expires_in || 3600) * 1000 }),
        groupId: null, groupName: null,
      };
      await db.set('pluto:roblox-group-connection:' + state.guildId, record);
      return res.redirect('/?roblox=connected&guild=' + encodeURIComponent(state.guildId) + '#roblox');
    }

    await db.delete(stateKey);

    const clientId = process.env.ROBLOX_CLIENT_ID;
    const clientSecret = process.env.ROBLOX_CLIENT_SECRET;
    const redirectUri = process.env.ROBLOX_REDIRECT_URI || 'https://useplutobot.xyz/roblox/callback';
    if (!clientId || !clientSecret) throw new Error('Roblox OAuth credentials are not configured.');
    const tokenForm = new URLSearchParams({
      grant_type: 'authorization_code',
      code: String(req.query.code),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code_verifier: saved.verifier,
    });
    const tokenResponse = await fetch('https://apis.roblox.com/oauth/v1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: tokenForm,
    });
    const token = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !token.access_token) {
      console.error('Roblox token exchange failed:', token.error || token.error_description || tokenResponse.status);
      return res.status(400).send(verificationPage('Roblox authorization failed', 'Roblox could not complete the secure sign-in. Return to Discord and try again.'));
    }

    const profileResponse = await fetch('https://apis.roblox.com/oauth/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + token.access_token, Accept: 'application/json' },
    });
    const profile = await profileResponse.json().catch(() => ({}));
    if (!profileResponse.ok || !/^\d{1,20}$/.test(String(profile.sub || ''))) {
      throw new Error('Roblox did not return a valid account identity.');
    }

    const robloxId = String(profile.sub);
    const discordKey = 'pluto:roblox-link:discord:' + state.userId;
    const robloxKey = 'pluto:roblox-link:roblox:' + robloxId;

    const cfg = await db.get('guild:' + state.guildId + ':config', {});
    const verification = cfg?.verification;
    const panel = state.panelId ? (verification?.panels || []).find(item => item.id === state.panelId && item.enabled !== false) : verification;
    if (!verification?.enabled || !panel || !['roblox', 'both'].includes(panel.mode || 'general') ||
        !/^\d{17,20}$/.test(panel.roleId || '')) {
      return res.status(403).send(verificationPage('Verification unavailable', 'This server is no longer configured for Roblox verification. Return to Discord and contact server staff.'));
    }

    const auth = { headers: { Authorization: 'Bot ' + BOT_TOKEN } };
    const [member, roles, botUser] = await Promise.all([
      discord('/guilds/' + state.guildId + '/members/' + state.userId, auth),
      discord('/guilds/' + state.guildId + '/roles', auth),
      discord('/users/@me', auth),
    ]);
    const botMember = await discord('/guilds/' + state.guildId + '/members/' + botUser.id, auth);
    const role = roles.find(item => item.id === panel.roleId);
    const botRoles = (botMember.roles || []).map(id => roles.find(item => item.id === id)).filter(Boolean);
    const topRole = botRoles.sort((a, b) => b.position - a.position)[0];
    const canManageRoles = botRoles.some(item => {
      const permissions = BigInt(item.permissions || '0');
      return (permissions & 268435456n) === 268435456n || (permissions & 8n) === 8n;
    });
    if (!role || role.managed || role.id === state.guildId || !topRole || role.position >= topRole.position || !canManageRoles) {
      throw new Error('Pluto cannot assign the configured Verified role. Check its Manage Roles permission and role hierarchy.');
    }

    // Serialize link checks and writes so two simultaneous callbacks cannot claim one Roblox ID.
    const lockClient = await db.db.pool.connect();
    let link;
    let existingDiscordLink;
    try {
      await lockClient.query('BEGIN');
      const lockKeys = ['discord:' + state.userId, 'roblox:' + robloxId].sort();
      for (const lockKey of lockKeys) {
        await lockClient.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['pluto-roblox-link:' + lockKey]);
      }
      [existingDiscordLink,] = await Promise.all([db.get(discordKey, null)]);
      const existingRobloxLink = await db.get(robloxKey, null);
      if (existingRobloxLink && String(existingRobloxLink.discordId) !== state.userId) {
        await lockClient.query('ROLLBACK');
        return res.status(409).send(verificationPage('Roblox account already linked', 'This Roblox account is already connected to another Discord account. Each Roblox account can only be linked once.'));
      }
      if (existingDiscordLink && String(existingDiscordLink.robloxId) !== robloxId) {
        await lockClient.query('ROLLBACK');
        return res.status(409).send(verificationPage('Discord account already linked', 'Your Discord account is already linked to a different Roblox account. Contact server staff if you need help changing it.'));
      }

      const linkedAt = existingDiscordLink?.linkedAt || new Date().toISOString();
      link = {
        discordId: state.userId,
        robloxId,
        username: profile.preferred_username || profile.nickname || profile.name || 'Unknown',
        displayName: profile.name || profile.nickname || profile.preferred_username || 'Unknown',
        profileUrl: profile.profile || ('https://www.roblox.com/users/' + robloxId + '/profile'),
        picture: profile.picture || null,
        accountCreatedAt: Number.isFinite(Number(profile.created_at)) ? Number(profile.created_at) : null,
        linkedAt,
        updatedAt: new Date().toISOString(),
      };
      const writes = await Promise.all([db.set(discordKey, link), db.set(robloxKey, link)]);
      if (writes.some(result => result !== true)) throw new Error('Could not persist the Roblox account link.');
      await lockClient.query('COMMIT');
    } catch (error) {
      await lockClient.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      lockClient.release();
    }

    const alreadyHadRole = (member.roles || []).includes(role.id);
    if (!alreadyHadRole) {
      await discord('/guilds/' + state.guildId + '/members/' + state.userId + '/roles/' + role.id, {
        method: 'PUT',
        headers: { Authorization: 'Bot ' + BOT_TOKEN },
      });
    }

    const guild = await discord('/guilds/' + state.guildId, auth);
    if (panel.logChannelId && /^\d{17,20}$/.test(panel.logChannelId)) {
      await discord('/channels/' + panel.logChannelId + '/messages', {
        method: 'POST',
        headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [{
          title: 'Roblox Account Verified',
          color: 0xA78BFA,
          fields: [
            { name: 'Discord Member', value: '<@' + state.userId + '> (' + state.userId + ')' },
            { name: 'Roblox Account', value: '[' + link.username + '](' + link.profileUrl + ') (' + robloxId + ')' },
            { name: 'Display Name', value: String(link.displayName).slice(0, 100) },
            { name: 'Role Assigned', value: '<@&' + role.id + '>' },
            { name: 'Method', value: 'Roblox OAuth 2.0' },
          ],
          timestamp: new Date().toISOString(),
          footer: { text: 'Pluto Verification' },
        }] }),
      }).catch(error => console.warn('Roblox verification log failed:', error.message));
    }

    const dm = await discord('/users/@me/channels', {
      method: 'POST',
      headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient_id: state.userId }),
    }).catch(() => null);
    if (dm) await discord('/channels/' + dm.id + '/messages', {
      method: 'POST',
      headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ embeds: [{
        title: 'Roblox account verified!',
        description: 'Your Roblox account **' + link.username + '** is now linked to your Discord account in **' + guild.name + '**. Your verified role has been assigned.',
        color: 0xA78BFA,
        footer: { text: 'Pluto ✦ Secure Roblox Verification' },
      }] }),
    }).catch(error => console.warn('Roblox verification DM failed:', error.message));

    return res.send(verificationPage('You’re verified!', 'Your Roblox account has been securely linked to Discord and your server role has been assigned. You can return to Discord now.', true));
  } catch (error) {
    console.error('Roblox OAuth callback failed:', error.message);
    return res.status(500).send(verificationPage('Could not complete verification', 'Please return to Discord and run /verify again. If the problem continues, contact server staff.'));
  }
});

app.get('/auth/login', async (req, res) => {
  const requestedReturn = String(req.query.returnTo || '/');
  const returnTo = requestedReturn === '/support' ? '/support' : (requestedReturn === '/pluto-intelligence-4e7b9c2f81d64a53b6e0a7d9' ? requestedReturn : '/');
  try { const existing = await session(req); if (existing) { const active = await freshSession(existing); setSession(res, active.id); return res.redirect(returnTo); } } catch {}
  const state = crypto.randomBytes(24).toString('hex');
  res.cookie('pluto_dashboard_return', returnTo, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 300000 });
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
    const destination = cookies(req).pluto_dashboard_return || '/';
    res.clearCookie('pluto_dashboard_return', { path: '/' });
    res.redirect(destination);
  } catch (error) { console.error('Discord OAuth failed:', error.message); res.status(500).send('Discord sign-in failed. Please try again.'); }
});
app.post('/auth/logout', requireSession, async (req, res) => {
  await db.delete('temp:pluto_dashboard_session:' + req.session.id);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

const OWNER_DISCORD_ID = '1394819585630408814';
const OWNER_CONSOLE_PATH = '/pluto-intelligence-4e7b9c2f81d64a53b6e0a7d9';
async function requireOwner(req, res, next) {
  if (req.session?.user?.id !== OWNER_DISCORD_ID) return res.status(404).send('Not found.');
  next();
}
app.get(OWNER_CONSOLE_PATH, async (req, res) => {
  try {
    const active = await session(req);
    if (!active) return res.redirect('/auth/login?returnTo=' + encodeURIComponent(OWNER_CONSOLE_PATH));
    const fresh = await freshSession(active);
    setSession(res, fresh.id);
    if (fresh.user.id !== OWNER_DISCORD_ID) return res.status(404).send('Not found.');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(path.join(root, 'owner.html'));
  } catch { return res.redirect('/auth/login?returnTo=' + encodeURIComponent(OWNER_CONSOLE_PATH)); }
});
const ownerOnly = [requireSession, requireOwner];
const ownerAuditKey = 'pluto:intelligence:actions';
async function appendOwnerAudit(entry) {
  const rows = await db.get(ownerAuditKey, []);
  rows.unshift({ ...entry, at: Date.now() });
  await db.set(ownerAuditKey, rows.slice(0, 500));
}
function snowflakeDate(id) {
  try { return new Date(Number((BigInt(id) >> 22n) + 1420070400000n)).toISOString(); } catch { return null; }
}
app.get('/api/owner/servers', ...ownerOnly, async (req, res) => {
  try {
    const userGuilds = await discord('/users/@me/guilds', { headers: { Authorization: 'Bearer ' + req.session.accessToken } });
    const found = [];
    for (let i = 0; i < userGuilds.length; i += 5) {
      const batch = await Promise.all(userGuilds.slice(i, i + 5).map(async g => {
        try {
          const live = await discord('/guilds/' + g.id + '?with_counts=true', { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
          const meta = await db.get('pluto:intelligence:guild:' + g.id, {});
          const savedInvite = await db.get('pluto:intelligence:invite:' + g.id, null);
          return { id: live.id, name: live.name, icon: live.icon, ownerId: live.owner_id, memberCount: live.approximate_member_count ?? live.member_count ?? null, createdAt: snowflakeDate(live.id), joinedAt: meta.joinedAt || null, inviterId: meta.inviterId || null, lastActiveAt: meta.lastActiveAt || null, lastPlutoActivityAt: meta.lastPlutoActivityAt || null, invite: savedInvite?.url || null };
        } catch { return null; }
      }));
      found.push(...batch.filter(Boolean));
    }
    found.sort((a,b) => a.name.localeCompare(b.name));
    res.json({ servers: found, owner: req.session.user });
  } catch (error) { console.error('Owner intelligence server list failed:', error.message); res.status(502).json({ error: 'Could not retrieve Pluto server data.' }); }
});
app.get('/api/owner/servers/:guildId', ...ownerOnly, async (req, res) => {
  try {
    if (!/^\d{17,20}$/.test(req.params.guildId)) return res.status(400).json({ error: 'Invalid server ID.' });
    const guildId = req.params.guildId;
    const [guild, config, meta, invite, cases, blacklist, channels] = await Promise.all([
      discord('/guilds/' + guildId + '?with_counts=true', { headers: { Authorization: 'Bot ' + BOT_TOKEN } }),
      db.get('guild:' + guildId + ':config', {}),
      db.get('pluto:intelligence:guild:' + guildId, {}),
      db.get('pluto:intelligence:invite:' + guildId, null),
      db.get('moderation_cases_list_' + guildId, []),
      db.get('pluto:intelligence:blacklist:' + guildId, null),
      discord('/guilds/' + guildId + '/channels', { headers: { Authorization: 'Bot ' + BOT_TOKEN } })
    ]);
    const members = [];
    let after = null, memberFetchError = null;
    try {
      while (members.length < 10000) {
        const query = '?limit=1000' + (after ? '&after=' + after : '');
        const page = await discord('/guilds/' + guildId + '/members' + query, { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
        if (!Array.isArray(page) || !page.length) break;
        members.push(...page);
        after = page[page.length - 1]?.user?.id || null;
        if (page.length < 1000) break;
      }
    } catch (error) { memberFetchError = error.message; }
    const activityKeys = await db.list('pluto:intelligence:member:' + guildId + ':').catch(() => []);
    const activityEntries = await Promise.all(activityKeys.map(async key => [key.split(':').at(-1), await db.get(key, null)]));
    const activityByUser = new Map(activityEntries.filter(([, value]) => value).map(([id, value]) => [id, value]));
    const verificationRoleId = config?.verification?.enabled ? config.verification.roleId : null;
    const now = Date.now(), activeWindow = 30 * 24 * 60 * 60 * 1000;
    const safeCases = (Array.isArray(cases) ? cases : []).sort((a,b) => new Date(b.createdAt)-new Date(a.createdAt)).slice(0,200);
    res.json({
      guild: { id:guild.id, name:guild.name, icon:guild.icon, ownerId:guild.owner_id, memberCount:guild.approximate_member_count ?? guild.member_count ?? null, createdAt:snowflakeDate(guild.id), joinedAt:meta?.joinedAt||null, inviterId:meta?.inviterId||null, lastActiveAt:meta?.lastActiveAt||null, lastPlutoActivityAt:meta?.lastPlutoActivityAt||null, invite:invite?.url||null },
      channels: channels.map(c=>({id:c.id,name:c.name,type:c.type})),
      verificationConfigured: Boolean(verificationRoleId),
      verificationRoleId: verificationRoleId || null,
      memberLimitReached: members.length >= 10000,
      memberFetchError,
      members: members.map(m => {
        const activity = activityByUser.get(m.user.id);
        const lastMessageAt = activity?.lastMessageAt || null;
        const lastMessageTime = lastMessageAt ? new Date(lastMessageAt).getTime() : 0;
        return {
          id:m.user.id, username:m.user.username, globalName:m.user.global_name||null,
          avatar:m.user.avatar, joinedAt:m.joined_at, bot:m.user.bot,
          verified: verificationRoleId ? (m.roles || []).includes(verificationRoleId) : null,
          lastMessageAt,
          lastChannelId:activity?.lastChannelId||null,
          lastChannelName:activity?.lastChannelName||null,
          activityStatus: lastMessageTime ? (now - lastMessageTime <= activeWindow ? 'active' : 'inactive') : 'not_tracked'
        };
      }),
      moderationCases:safeCases,
      blacklist
    });
  } catch (error) {
    console.error('Owner intelligence server detail failed:', error.message);
    res.status(502).json({ error: 'Could not load this server or its member list. Check Pluto’s Server Members Intent and permissions.' });
  }
});
app.get('/api/owner/servers/:guildId/members/:userId/messages', ...ownerOnly, async (req, res) => {
  try {
    const { guildId, userId } = req.params;
    if (!/^\d{17,20}$/.test(guildId) || !/^\d{17,20}$/.test(userId)) return res.status(400).json({ error: 'Invalid server or member ID.' });
    await discord('/guilds/' + guildId, { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
    const rows = await db.get('pluto:intelligence:messages:' + guildId + ':' + userId, []);
    const messages = (Array.isArray(rows) ? rows : []).slice(-250).reverse();
    res.json({ messages, limit: 250 });
  } catch (error) {
    console.error('Owner member chat history failed:', error.message);
    res.status(502).json({ error: 'Could not load this member’s chat history.' });
  }
});
app.get('/api/owner/blacklist', ...ownerOnly, async (_req,res) => {
  try {
    const keys = await db.list('pluto:intelligence:blacklist:');
    const entries = await Promise.all(keys.map(async key => ({ guildId:key.split(':').at(-1), ...(await db.get(key, {})) })));
    res.json({ entries });
  } catch { res.status(500).json({ error:'Could not load the server blacklist.' }); }
});
app.get('/api/owner/audit', ...ownerOnly, async (_req,res) => {
  res.json({ actions: await db.get(ownerAuditKey, []) });
});
app.post('/api/owner/servers/:guildId/invite', ...ownerOnly, async (req,res) => {
  try {
    const guildId=req.params.guildId;
    if(!/^\d{17,20}$/.test(guildId)) return res.status(400).json({error:'Invalid server ID.'});
    const existing=await db.get('pluto:intelligence:invite:'+guildId,null);
    if(existing?.url) return res.json({invite:existing.url,createdAt:existing.createdAt,reused:true});
    const channels=await discord('/guilds/'+guildId+'/channels',{headers:{Authorization:'Bot '+BOT_TOKEN}});
    const candidates=channels.filter(c=>[0,5].includes(c.type));
    let created=null,lastError=null;
    for(const channel of candidates){
      try {
        created=await discord('/channels/'+channel.id+'/invites',{method:'POST',headers:{Authorization:'Bot '+BOT_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({max_age:0,max_uses:0,temporary:false,unique:true})});
        break;
      } catch(error){lastError=error;}
    }
    if(!created) return res.status(403).json({error:'Pluto could not create a permanent invite. It needs Create Invite permission in at least one text or announcement channel.'});
    const saved={url:'https://discord.gg/'+created.code,code:created.code,channelId:created.channel_id,createdAt:new Date().toISOString(),maxAge:created.max_age,maxUses:created.max_uses};
    await db.set('pluto:intelligence:invite:'+guildId,saved);
    await appendOwnerAudit({type:'invite_created',guildId,detail:'Created a permanent server invite.'});
    res.json({invite:saved.url,createdAt:saved.createdAt,reused:false});
  } catch(error){console.error('Owner permanent invite failed:',error.message);res.status(502).json({error:'Could not create a permanent invite for this server.'});}
});
app.post('/api/owner/servers/:guildId/action', ...ownerOnly, async (req,res) => {
  try {
    const guildId=req.params.guildId;
    if(!/^\d{17,20}$/.test(guildId)) return res.status(400).json({error:'Invalid server ID.'});
    const action=String(req.body?.action||'');
    const reason=String(req.body?.reason||'').trim().slice(0,500);
    if(!['remove','blacklist'].includes(action)) return res.status(400).json({error:'Choose remove or blacklist.'});
    if(!reason) return res.status(400).json({error:'A reason is required.'});
    await discord('/guilds/'+guildId,{headers:{Authorization:'Bot '+BOT_TOKEN}});
    if(action==='blacklist') await db.set('pluto:intelligence:blacklist:'+guildId,{guildId,reason,createdAt:new Date().toISOString(),createdBy:OWNER_DISCORD_ID});
    await appendOwnerAudit({type:action==='blacklist'?'server_blacklisted':'server_removed',guildId,reason});
    await discord('/users/@me/guilds/'+guildId,{method:'DELETE',headers:{Authorization:'Bot '+BOT_TOKEN}});
    guildAuthorizationCache.clear();
    res.json({ok:true,action});
  } catch(error){console.error('Owner remote server action failed:',error.message);res.status(502).json({error:'Pluto could not leave that server. Check that it is still installed.'});}
});
app.post('/api/owner/blacklist/:guildId/remove', ...ownerOnly, async (req,res) => {
  const guildId=req.params.guildId;
  if(!/^\d{17,20}$/.test(guildId)) return res.status(400).json({error:'Invalid server ID.'});
  await db.delete('pluto:intelligence:blacklist:'+guildId);
  await appendOwnerAudit({type:'blacklist_removed',guildId});
  res.json({ok:true});
});

app.get('/api/me', requireSession, async (req, res) => {
  try {
    const guilds = await authorizedGuilds(req.session);
    res.json({ user: { ...req.session.user, avatarUrl: avatar(req.session.user) }, guilds });
  } catch (error) { console.error('Dashboard /api/me failed:', error.message); res.status(503).json({ error: 'Discord is temporarily unavailable while checking your servers. Your sign-in is still saved. Please retry.' }); }
});
async function commands() {
  const directory = path.resolve(root, '../src/commands');
  const { isCommandCategoryEnabled } = await import('../src/config/bot.js');
  const allowed = new Set([
    'addrole', 'afk', 'ask', 'avatar', 'antiinvite', 'antinuke', 'antiraid', 'antispam', 'ban', 'boticon', 'botname', 'botrestart', 'cases', 'clean',
    'dadjoke', 'deleterole', 'dm', 'dog', 'flip', 'ignorerole', 'joinrole', 'kick', 'membercount',
    'lock', 'logging', 'massban', 'masskick', 'modconfig', 'modlogs', 'nickname',
    'ping', 'poll', 'prefix', 'purge', 'reactionroles', 'removerole', 'robloxrank', 'review', 'role', 'roll', 'say', 'suggestion', 'ticket',
    'serverinfo', 'slowmode', 'softban', 'timedmessage', 'timeout', 'unban', 'unlock', 'untimeout',
    'uptime', 'usernotes', 'verification', 'verify', 'warn', 'warnings', 'whois'
  ]);
  const extras = new Set(['ask', 'avatar', 'flip', 'membercount', 'ping', 'roll', 'serverinfo', 'uptime', 'verification']);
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
          category: name === 'verification' ? 'Verification' : (extras.has(name) ? 'Moderation' : category),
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

app.post('/api/guilds/:guildId/roblox/connect', requireSession, authorizeGuild, async (req, res) => {
  try {
    const clientId = process.env.ROBLOX_CLIENT_ID;
    const clientSecret = process.env.ROBLOX_CLIENT_SECRET;
    if (!clientId || !clientSecret || VERIFY_SECRET.length < 32) return res.status(503).json({ error: 'Roblox OAuth is not configured on Pluto.' });
    const nonce = crypto.randomBytes(24).toString('hex');
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const expiresAt = Date.now() + 10 * 60 * 1000;
    const payload = Buffer.from(JSON.stringify({ flow: 'manage', guildId: String(req.params.guildId), userId: String(req.session.user.id), nonce, expiresAt })).toString('base64url');
    const signature = crypto.createHmac('sha256', VERIFY_SECRET).update(payload).digest('base64url');
    await db.set('temp:pluto_roblox_state:' + nonce, { flow: 'manage', guildId: String(req.params.guildId), userId: String(req.session.user.id), verifier, expiresAt }, 600);
    const redirectUri = process.env.ROBLOX_REDIRECT_URI || 'https://useplutobot.xyz/roblox/callback';
    const query = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid profile group:read group:write', state: payload + '.' + signature, code_challenge: challenge, code_challenge_method: 'S256' });
    return res.json({ url: 'https://apis.roblox.com/oauth/v1/authorize?' + query.toString() });
  } catch (error) { console.error('Roblox management OAuth start failed:', error.message); return res.status(500).json({ error: 'Could not start Roblox authorization.' }); }
});

app.get('/api/guilds/:guildId/roblox', requireSession, authorizeGuild, async (req, res) => {
  const record = await db.get('pluto:roblox-group-connection:' + req.params.guildId, null);
  if (!record) return res.json({ connected: false, group: null });
  return res.json({ connected: true, account: { id: record.robloxUserId, username: record.username, displayName: record.displayName, linkedAt: record.linkedAt }, group: record.groupId ? { id: record.groupId, name: record.groupName } : null });
});

app.post('/api/guilds/:guildId/roblox/group', requireSession, authorizeGuild, async (req, res) => {
  try {
    const groupId = String(req.body?.groupId || '').trim();
    if (!/^\d{1,20}$/.test(groupId) || BigInt(groupId) <= 0n) return res.status(400).json({ error: 'Enter a valid Roblox group ID.' });
    const key = 'pluto:roblox-group-connection:' + req.params.guildId;
    const record = await db.get(key, null);
    const previousGroupId = record?.groupId || null;
    if (!record?.token) return res.status(409).json({ error: 'Connect a Roblox account before selecting a group.' });
    const secret = crypto.scryptSync(VERIFY_SECRET, 'pluto-roblox-group-oauth-v1', 32);
    const stored = record.token;
    const decipher = crypto.createDecipheriv('aes-256-gcm', secret, Buffer.from(stored.iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(stored.tag, 'base64url'));
    const token = JSON.parse(Buffer.concat([decipher.update(Buffer.from(stored.data, 'base64url')), decipher.final()]).toString('utf8'));
    let accessToken = token.accessToken;
    if (token.expiresAt < Date.now() + 60000 && token.refreshToken) {
      const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refreshToken, client_id: process.env.ROBLOX_CLIENT_ID, client_secret: process.env.ROBLOX_CLIENT_SECRET });
      const refreshedResponse = await fetch('https://apis.roblox.com/oauth/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form });
      const refreshed = await refreshedResponse.json().catch(() => ({}));
      if (!refreshedResponse.ok || !refreshed.access_token) return res.status(401).json({ error: 'Roblox authorization expired. Reconnect the account.' });
      accessToken = refreshed.access_token;
      token.refreshToken = refreshed.refresh_token || token.refreshToken;
      token.expiresAt = Date.now() + Number(refreshed.expires_in || 3600) * 1000;
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', secret, iv);
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(token), 'utf8'), cipher.final()]);
      record.token = { version: 1, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), data: encrypted.toString('base64url') };
      await db.set(key, record);
    }
    const roles = [];
    let pageToken = null, roleBody = {};
    do {
      const roleUrl = 'https://apis.roblox.com/cloud/v2/groups/' + encodeURIComponent(groupId) + '/roles?maxPageSize=20' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
      const response = await fetch(roleUrl, { headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' } });
      roleBody = await response.json().catch(() => ({}));
      if (!response.ok) return res.status(response.status === 403 ? 403 : 400).json({ error: response.status === 403 ? 'The connected Roblox account cannot manage or view this group with the granted permissions.' : 'Roblox could not load this group. Check the group ID and try again.' });
      roles.push(...(roleBody.groupRoles || roleBody.roles || []));
      pageToken = roleBody.nextPageToken || null;
    } while (pageToken && roles.length < 500);
    const groupResponse = await fetch('https://apis.roblox.com/cloud/v2/groups/' + encodeURIComponent(groupId), { headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' } });
    const groupBody = await groupResponse.json().catch(() => ({}));
    record.groupId = groupId;
    if (previousGroupId && previousGroupId !== groupId) {
      const managementKey = 'pluto:roblox-management:' + req.params.guildId;
      const management = await db.get(managementKey, {});
      management.activity = { ...(management.activity || {}), enabled: false, integrationKeyHash: null };
      management.applications = { ...(management.applications || {}), enabled: false, publicToken: null, autoRankRoleId: null };
      management.roleBinds = [];
      management.sessions = (management.sessions || []).map(item => ({ ...item, status: ['scheduled', 'in_progress'].includes(item.status) ? 'cancelled' : item.status }));
      await db.set(managementKey, management);
    }
    record.groupName = groupBody.displayName || groupBody.name || roleBody.group?.name || roleBody.name || ('Group ' + groupId);
    record.roles = roles.map(role => {
      const rawId = role.id || role.roleId || role.path || '';
      const id = String(rawId).split('/').filter(Boolean).at(-1);
      return { id, name: role.displayName || role.name || ('Role ' + id), rank: role.rank ?? null, path: role.path || ('groups/' + groupId + '/roles/' + id) };
    }).filter(role => /^\d{1,20}$/.test(String(role.id)));
    record.token = record.token || stored;
    record.updatedAt = new Date().toISOString();
    await db.set(key, record);
    return res.json({ success: true, group: { id: record.groupId, name: record.groupName }, roles: record.roles });
  } catch (error) { console.error('Roblox group selection failed:', error.message); return res.status(500).json({ error: 'Could not connect that Roblox group.' }); }
});

app.delete('/api/guilds/:guildId/roblox', requireSession, authorizeGuild, async (req, res) => {
  const guildId = req.params.guildId;
  await db.delete('pluto:roblox-group-connection:' + guildId);
  const managementKey = 'pluto:roblox-management:' + guildId;
  const management = await db.get(managementKey, {});
  management.activity = { ...(management.activity || {}), enabled: false, integrationKeyHash: null };
  management.applications = { ...(management.applications || {}), enabled: false, publicToken: null, autoRankRoleId: null };
  management.roleBinds = [];
  management.sessions = (management.sessions || []).map(item => ({ ...item, status: ['scheduled', 'in_progress'].includes(item.status) ? 'cancelled' : item.status }));
  await db.set(managementKey, management);
  return res.json({ success: true });
});

app.get('/api/commands', requireSession, async (_req, res) => {
  commandCache ||= await commands();
  res.json({ commands: commandCache });
});
app.get('/api/guilds/:guildId/data', requireSession, authorizeGuild, async (req, res) => {
  try {
    const id = req.guild.id;
    const values = await Promise.all([db.get('guild:' + id + ':config', {}), db.get('moderation_cases_list_' + id, []), db.get('guild:' + id + ':join_roles', []), db.get('guild:' + id + ':welcome', {})]);
    const config = values[0] || {};
    const cases = Array.isArray(values[1]) ? values[1] : [];
    const joinRoles = Array.isArray(values[2]) ? values[2] : [];
    const welcome = values[3] && typeof values[3] === 'object' ? values[3] : {};
    cases.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ guild: req.guild, config, joinRoles, welcome, moderationCases: cases.slice(0, 100), stats: { moderationCases: cases.length } });
  } catch (error) { console.error('Dashboard data error:', error.message); res.status(500).json({ error: 'Could not load server data.' }); }
});
app.put('/api/guilds/:guildId/settings', requireSession, authorizeGuild, async (req, res) => {
  try {
    const id = req.guild.id, current = await db.get('guild:' + id + ':config', {}) || {}, next = { ...current }, body = req.body || {};
    if (typeof body.moderationDms === 'boolean') next.moderationDms = body.moderationDms;
    if (typeof body.prefix === 'string' && body.prefix.length > 0 && body.prefix.length <= 5 && !/\s/.test(body.prefix) && !body.prefix.startsWith('/')) next.prefix = body.prefix;
    if (typeof body.loggingEnabled === 'boolean') next.logging = { ...(current.logging || {}), enabled: body.loggingEnabled };
    if (body.auditChannelId === null || (typeof body.auditChannelId === 'string' && /^\d{17,20}$/.test(body.auditChannelId))) next.logging = { ...(next.logging || current.logging || {}), channels: { ...((next.logging || current.logging || {}).channels || {}), audit: body.auditChannelId } };
    if (body.modRole === null || (typeof body.modRole === 'string' && /^\d{17,20}$/.test(body.modRole))) next.modRole = body.modRole;
    if (Array.isArray(body.managerRoles) && body.managerRoles.length <= 30 && body.managerRoles.every(x => typeof x === 'string' && /^\d{17,20}$/.test(x))) next.managerRoles = [...new Set(body.managerRoles)];
    for (const field of ['welcomeChannel','autoRole','reportChannelId','birthdayChannelId']) if (body[field] === null || (typeof body[field] === 'string' && /^\d{17,20}$/.test(body[field]))) next[field] = body[field];
    if (typeof body.welcomeMessage === 'string' && body.welcomeMessage.length <= 1800) next.welcomeMessage = body.welcomeMessage;
    await db.set('guild:' + id + ':config', next);
    res.json({ ok: true, config: next });
  } catch (error) { console.error('Settings save failed:', error.message); res.status(400).json({ error: 'Settings could not be saved. Please check the values.' }); }
});

app.get('/api/guilds/:guildId/channels', requireSession, authorizeGuild, async (req, res) => {
  try {
    const channels = await discord('/guilds/' + req.guild.id + '/channels', { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
    res.json({ channels: channels.filter(c => c.type === 0).map(c => ({ id: c.id, name: c.name })) });
  } catch (error) { console.error('Dashboard channel fetch failed:', error.message); res.status(502).json({ error: 'Could not load Discord channels: ' + error.message }); }
});

app.get('/api/guilds/:guildId/roles', requireSession, authorizeGuild, async (req, res) => {
  try { const roles = await discord('/guilds/' + req.guild.id + '/roles', { headers: { Authorization: 'Bot ' + BOT_TOKEN } }); res.json({ roles: roles.filter(r => !r.managed && r.name !== '@everyone').sort((a,b) => b.position-a.position).map(r => ({ id:r.id, name:r.name, position:r.position })) }); }
  catch (error) { console.error('Dashboard role fetch failed:', error.message); res.status(502).json({ error: 'Could not load server roles: ' + error.message }); }
});
function hasPermission(value, bit) { try { return (BigInt(value || '0') & BigInt(bit)) === BigInt(bit); } catch { return false; } }
function requireUserPermission(req, res, bit, message) {
  if (req.guild.owner || hasPermission(req.guild.permissions, bit) || hasPermission(req.guild.permissions, 8n)) return true;
  res.status(403).json({ error: message }); return false;
}
async function botMemberAndRoles(guildId) {
  const botUser = await discord('/users/@me', { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
  const [member, roles] = await Promise.all([
    discord('/guilds/' + guildId + '/members/' + botUser.id, { headers: { Authorization: 'Bot ' + BOT_TOKEN } }),
    discord('/guilds/' + guildId + '/roles', { headers: { Authorization: 'Bot ' + BOT_TOKEN } })
  ]);
  const roleMap = new Map(roles.map(r => [r.id, r]));
  const top = (member.roles || []).map(id => roleMap.get(id)).filter(Boolean).sort((a,b)=>b.position-a.position)[0];
  let permissions = 0n;
  for (const role of roles) if (role.id === guildId || (member.roles || []).includes(role.id)) permissions |= BigInt(role.permissions || '0');
  return { member, roles, topPosition: top?.position || 0, permissions };
}
async function topPosition(guildId, member) {
  const roles = await discord('/guilds/' + guildId + '/roles', { headers: { Authorization: 'Bot ' + BOT_TOKEN } }), map = new Map(roles.map(r => [r.id,r]));
  return (member.roles || []).map(id => map.get(id)).filter(Boolean).sort((a,b)=>b.position-a.position)[0]?.position || 0;
}
async function saveDashboardCase(guildId, action, targetUserId, reason, moderator, duration) {
  const caseId = await db.increment('moderation_cases_' + guildId, 1);
  const record = { caseId, action, target: 'User ' + targetUserId + ' (' + targetUserId + ')', executor: (moderator.global_name || moderator.username) + ' (' + moderator.id + ')', reason: reason || 'No reason provided', targetUserId, moderatorId: moderator.id, ...(duration ? { duration } : {}), createdAt: new Date().toISOString(), metadata: { userId: targetUserId, moderatorId: moderator.id, source: 'dashboard' } };
  await db.set('moderation_case_' + guildId + '_' + caseId, record);
  const key = 'moderation_cases_list_' + guildId, list = await db.get(key, []);
  await db.set(key, (Array.isArray(list) ? [...list, record] : [record]).slice(-1000));
  return record;
}
async function sendModerationDM(guild, record) {
  const guildConfig = await db.get('guild:' + guild.id + ':config', {}) || {};
  if (guildConfig.moderationDms === false) return false;
  const headers = { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json' };
  const userChannel = await discord('/users/@me/channels', {
    method: 'POST',
    headers,
    body: JSON.stringify({ recipient_id: record.targetUserId })
  });
  const actionLabels = {
    'User Warned': 'Warning',
    'Member Timed Out': 'Timeout',
    'Member Banned': 'Ban',
    'Member Kicked': 'Kick',
    'Member Softbanned': 'Softban',
    'Member Unbanned': 'Unban'
  };
  const fields = [
    { name: 'Server', value: String(guild.name || 'Unknown server').slice(0, 1024), inline: false },
    { name: 'Action', value: actionLabels[record.action] || record.action, inline: true },
    { name: 'Moderator', value: '<@' + record.moderatorId + '>', inline: true },
    { name: 'Reason', value: String(record.reason || 'No reason provided').slice(0, 1024), inline: false },
    { name: 'Case', value: '#' + record.caseId, inline: true }
  ];
  if (record.duration) fields.push({ name: 'Duration', value: String(record.duration), inline: true });
  await discord('/channels/' + userChannel.id + '/messages', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      embeds: [{
        title: 'A moderation action was taken in a server',
        description: 'Pluto is notifying you that a moderator took an action involving your account.',
        color: 0x7654C8,
        fields,
        footer: { text: 'Pluto · Moderation notice' },
        timestamp: record.createdAt
      }],
      allowed_mentions: { parse: [], users: [record.moderatorId] }
    })
  });
  return true;
}

async function sendDashboardModLog(guildId, record) {
  const config = await db.get('guild:' + guildId + ':config', {}) || {};
  const channelId = config.logging?.channels?.audit ?? config.logging?.channelId ?? config.logChannelId;
  if (!channelId) throw new Error('No Audit channel is configured. Open Settings and select an Audit channel.');
  const headers = { Authorization: 'Bot ' + BOT_TOKEN };
  const channel = await discord('/channels/' + channelId, { headers });
  if (channel.guild_id !== guildId || channel.type !== 0) throw new Error('The configured Audit channel is not a text channel in this server.');
  const bot = await botMemberAndRoles(guildId);
  const overwrites = channel.permission_overwrites || [];
  let permissions = bot.permissions;
  const everyone = overwrites.find(x => x.id === guildId && x.type === 0);
  if (everyone) permissions = (permissions & ~BigInt(everyone.deny || '0')) | BigInt(everyone.allow || '0');
  const roleOverwrites = overwrites.filter(x => x.type === 0 && x.id !== guildId && (bot.member.roles || []).includes(x.id));
  if (roleOverwrites.length) {
    let deny = 0n, allow = 0n;
    for (const overwrite of roleOverwrites) { deny |= BigInt(overwrite.deny || '0'); allow |= BigInt(overwrite.allow || '0'); }
    permissions = (permissions & ~deny) | allow;
  }
  const memberOverwrite = overwrites.find(x => x.type === 1 && x.id === bot.member.user.id);
  if (memberOverwrite) permissions = (permissions & ~BigInt(memberOverwrite.deny || '0')) | BigInt(memberOverwrite.allow || '0');
  const required = (1n << 11n) | (1n << 14n);
  if ((permissions & 8n) !== 8n && (permissions & required) !== required) throw new Error('Pluto needs Send Messages and Embed Links permissions in #' + channel.name + '.');
  const colors = { 'User Warned': 0xFEE75C, 'Member Timed Out': 0xF1C40F, 'Member Banned': 0x721919, 'Member Kicked': 0xFFA500, 'Member Softbanned': 0x721919, 'Member Unbanned': 0x3498db };
  const embed = {
    title: record.action + ' · Case #' + record.caseId,
    color: colors[record.action] || 0x7654C8,
    fields: [
      { name: 'User', value: '<@' + record.targetUserId + '> (' + record.targetUserId + ')', inline: true },
      { name: 'Moderator', value: '<@' + record.moderatorId + '> (' + record.moderatorId + ')', inline: true },
      { name: 'Reason', value: String(record.reason || 'No reason provided').slice(0, 1024), inline: false },
      ...(record.duration ? [{ name: 'Duration', value: String(record.duration), inline: true }] : [])
    ],
    footer: { text: 'Pluto Dashboard · Moderation' },
    timestamp: record.createdAt
  };
  await discord('/channels/' + channelId + '/messages', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } })
  });
  return true;
}


app.post('/api/guilds/:guildId/logging/test', requireSession, authorizeGuild, async (req, res) => {
  try {
    if (!requireUserPermission(req, res, 32n, 'You need Manage Server permission to test the Audit channel.')) return;
    const channelId = String(req.body.channelId || '').trim();
    if (!/^\d{17,20}$/.test(channelId)) return res.status(400).json({ error: 'Choose an Audit channel first.' });
    const config = await db.get('guild:' + req.guild.id + ':config', {}) || {};
    const previous = config.logging || {};
    const previousChannel = previous.channels?.audit ?? previous.channelId ?? config.logChannelId;
    const next = { ...config, logging: { ...previous, channels: { ...(previous.channels || {}), audit: channelId } } };
    await db.set('guild:' + req.guild.id + ':config', next);
    try {
      await sendDashboardModLog(req.guild.id, {
        action: 'Dashboard Log Test',
        caseId: 'TEST',
        targetUserId: req.session.user.id,
        moderatorId: req.session.user.id,
        reason: 'This is a test message. Dashboard moderation logs will appear in this channel.',
        createdAt: new Date().toISOString()
      });
      res.json({ ok: true });
    } catch (error) {
      if (previousChannel !== channelId) await db.set('guild:' + req.guild.id + ':config', config);
      throw error;
    }
  } catch (error) {
    console.error('Dashboard log test failed:', error.message);
    res.status(400).json({ error: error.message || 'Could not send a test log.' });
  }
});

app.patch('/api/guilds/:guildId/cases/:caseId', requireSession, authorizeGuild, async (req, res) => {
  try {
    const id = Number(req.params.caseId), reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    if (!Number.isInteger(id) || id < 1 || !reason || reason.length > 500) return res.status(400).json({ error: 'Enter a valid reason (1 to 500 characters).' });
    const key = 'moderation_case_' + req.guild.id + '_' + id, existing = await db.get(key, null);
    if (!existing) return res.status(404).json({ error: 'That case could not be found.' });
    const updated = { ...existing, reason, updatedAt: new Date().toISOString(), reasonUpdatedBy: req.session.user.id };
    await db.set(key, updated);
    const listKey = 'moderation_cases_list_' + req.guild.id, list = await db.get(listKey, []);
    if (Array.isArray(list)) await db.set(listKey, list.map(c => Number(c.caseId) === id ? updated : c));
    let dmSent = false;
    if (updated.targetUserId) {
      try {
        dmSent = await sendModerationDM(req.guild, {
          ...updated,
          action: 'Case Reason Updated',
          reason: 'The reason for case #' + id + ' was updated to: ' + reason,
          moderatorId: req.session.user.id,
          createdAt: updated.updatedAt
        });
      } catch (dmError) { console.warn('Case update DM could not be delivered:', dmError.message); }
    }
    res.json({ ok: true, case: updated, dmSent });
  } catch (error) { console.error('Case edit failed:', error.message); res.status(500).json({ error: 'Could not update this case.' }); }
});
app.delete('/api/guilds/:guildId/cases/:caseId', requireSession, authorizeGuild, async (req, res) => {
  try {
    const id = Number(req.params.caseId);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid case number.' });
    const key = 'moderation_case_' + req.guild.id + '_' + id;
    const existing = await db.get(key, null);
    if (!existing) return res.status(404).json({ error: 'That case could not be found.' });
    await db.delete(key);
    const listKey = 'moderation_cases_list_' + req.guild.id, list = await db.get(listKey, []);
    if (Array.isArray(list)) await db.set(listKey, list.filter(c => Number(c.caseId) !== id));
    let dmSent = false;
    if (existing.targetUserId) {
      try {
        dmSent = await sendModerationDM(req.guild, {
          ...existing,
          action: 'Case Deleted',
          reason: 'Case #' + id + ' (' + existing.action + ') was deleted from the server moderation records.',
          moderatorId: req.session.user.id,
          createdAt: new Date().toISOString()
        });
      } catch (dmError) { console.warn('Case deletion DM could not be delivered:', dmError.message); }
    }
    res.json({ ok: true, dmSent });
  } catch (error) { console.error('Case delete failed:', error.message); res.status(500).json({ error: 'Could not delete this case.' }); }
});
app.post('/api/guilds/:guildId/moderation', requireSession, authorizeGuild, async (req, res) => {
  const guildId = req.guild.id;
  const action = String(req.body.action || '').toLowerCase();
  const targetId = String(req.body.targetUserId || '').trim();
  const reason = String(req.body.reason || 'No reason provided').trim().slice(0, 500) || 'No reason provided';
  const duration = Number(req.body.duration);
  const deleteDays = 1;
  const guildConfig = await db.get('guild:' + guildId + ':config', {}) || {};
  const modLogChannelId = guildConfig.logging?.channels?.audit ?? guildConfig.logging?.channelId ?? guildConfig.logChannelId;
  if (!modLogChannelId) return res.status(400).json({ error: 'Set the server’s Audit channel under Server settings before using dashboard moderation. Pluto posts every dashboard action there.' });
  const supported = ['warn', 'timeout', 'ban', 'kick', 'softban', 'unban'];
  if (!supported.includes(action)) return res.status(400).json({ error: 'Unsupported moderation action.' });
  if (!/^\d{17,20}$/.test(targetId)) return res.status(400).json({ error: 'Enter a valid Discord user ID.' });

  // Warnings are handled by Pluto's own warning system and do not require a Discord moderation permission.
  const permission = action === 'warn' ? 0n : action === 'kick' ? 2n : ['ban', 'softban', 'unban'].includes(action) ? 4n : 1099511627776n;
  const permissionLabel = action === 'kick' ? 'Kick Members' : ['ban', 'softban', 'unban'].includes(action) ? 'Ban Members' : 'Moderate Members';
  if (permission !== 0n && !requireUserPermission(req, res, permission, 'You need ' + permissionLabel + ' permission.')) return;
  if (action === 'timeout' && (!Number.isInteger(duration) || duration < 1 || duration > 40320)) {
    return res.status(400).json({ error: 'Timeout duration must be between 1 minute and 28 days.' });
  }

  try {
    const bot = await botMemberAndRoles(guildId);
    if (permission !== 0n && (bot.permissions & permission) !== permission) return res.status(403).json({ error: 'Pluto is missing the required Discord permission.' });

    const targetMember = await discord('/guilds/' + guildId + '/members/' + targetId, {
      headers: { Authorization: 'Bot ' + BOT_TOKEN }
    }).catch(() => null);
    if (['warn', 'timeout', 'kick', 'softban'].includes(action) && !targetMember) {
      return res.status(404).json({ error: 'That user must be a member of this server.' });
    }

    // Role hierarchy is relevant to Discord moderation actions, not Pluto-managed warnings.
    if (targetMember && action !== 'warn') {
      const targetTop = await topPosition(guildId, targetMember);
      if (targetTop >= bot.topPosition) return res.status(403).json({ error: 'Pluto’s highest role must be above the target member’s highest role.' });
      if (!req.guild.owner) {
        const actorMember = await discord('/guilds/' + guildId + '/members/' + req.session.user.id, {
          headers: { Authorization: 'Bot ' + BOT_TOKEN }
        }).catch(() => null);
        if (!actorMember || await topPosition(guildId, actorMember) <= targetTop) {
          return res.status(403).json({ error: 'Your highest role must be above the target member’s highest role.' });
        }
      }
    }

    const auditReason = encodeURIComponent('Dashboard action by ' + req.session.user.username + ': ' + reason);
    let caseAction;
    if (action === 'warn') {
      await WarningService.addWarning({ guildId, userId: targetId, moderatorId: req.session.user.id, reason, timestamp: Date.now() });
      caseAction = 'User Warned';
    } else if (action === 'timeout') {
      const until = new Date(Date.now() + duration * 60000).toISOString();
      await discord('/guilds/' + guildId + '/members/' + targetId, {
        method: 'PATCH',
        headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json', 'X-Audit-Log-Reason': auditReason },
        body: JSON.stringify({ communication_disabled_until: until })
      });
      caseAction = 'Member Timed Out';
    } else if (action === 'ban') {
      await discord('/guilds/' + guildId + '/bans/' + targetId, {
        method: 'PUT',
        headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json', 'X-Audit-Log-Reason': auditReason },
        body: JSON.stringify({ delete_message_seconds: 0 })
      });
      caseAction = 'Member Banned';
    } else if (action === 'kick') {
      await discord('/guilds/' + guildId + '/members/' + targetId, {
        method: 'DELETE',
        headers: { Authorization: 'Bot ' + BOT_TOKEN, 'X-Audit-Log-Reason': auditReason }
      });
      caseAction = 'Member Kicked';
    } else if (action === 'softban') {
      await discord('/guilds/' + guildId + '/bans/' + targetId, {
        method: 'PUT',
        headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json', 'X-Audit-Log-Reason': auditReason },
        body: JSON.stringify({ delete_message_seconds: deleteDays * 86400 })
      });
      await discord('/guilds/' + guildId + '/bans/' + targetId, {
        method: 'DELETE',
        headers: { Authorization: 'Bot ' + BOT_TOKEN, 'X-Audit-Log-Reason': encodeURIComponent('Softban completed: ' + reason) }
      });
      caseAction = 'Member Softbanned';
    } else {
      await discord('/guilds/' + guildId + '/bans/' + targetId, {
        method: 'DELETE',
        headers: { Authorization: 'Bot ' + BOT_TOKEN, 'X-Audit-Log-Reason': auditReason }
      });
      caseAction = 'Member Unbanned';
    }

    const record = await saveDashboardCase(guildId, caseAction, targetId, reason, req.session.user, action === 'timeout' ? duration + ' minutes' : null);
    try {
      const logged = await sendDashboardModLog(guildId, record);
      if (!logged) return res.status(409).json({ error: 'Action completed and case saved, but no mod-logs channel is configured. Set the Audit channel under Server settings to receive dashboard moderation logs.', case: record, actionCompleted: true });
    } catch (logError) {
      console.error('Dashboard moderation log delivery failed:', logError.message);
      return res.status(502).json({ error: 'The Discord action and case were completed, but the mod-log message failed: ' + logError.message, case: record, actionCompleted: true });
    }
    let dmSent = false;
    if (guildConfig.moderationDms !== false) {
      try {
        await sendModerationDM(req.guild, record);
        dmSent = true;
      } catch (dmError) {
        console.warn('Moderation DM could not be delivered to ' + targetId + ': ' + dmError.message);
      }
    }
    res.json({ ok: true, case: record, dmSent });
  } catch (error) {
    console.error('Dashboard moderation action failed:', error.message);
    res.status(400).json({ error: error.message || 'Moderation action failed.' });
  }
});
app.put('/api/guilds/:guildId/welcome', requireSession, authorizeGuild, async (req,res) => {
  try {
    const key = 'guild:' + req.guild.id + ':welcome', current = await db.get(key,{}) || {}, next = { ...current }, body = req.body || {};
    for (const field of ['enabled','welcomePing','goodbyeEnabled','goodbyePing']) if (typeof body[field] === 'boolean') next[field] = body[field];
    for (const field of ['channelId','goodbyeChannelId']) if (body[field] === null || (typeof body[field] === 'string' && /^\d{17,20}$/.test(body[field]))) next[field] = body[field];
    for (const field of ['welcomeMessage','leaveMessage']) if (typeof body[field] === 'string' && body[field].length <= 2000) next[field] = body[field];
    if (body.welcomeImage === null || typeof body.welcomeImage === 'string') {
      if (typeof body.welcomeImage === 'string' && body.welcomeImage) {
        const url = new URL(body.welcomeImage);
        if (!['http:','https:'].includes(url.protocol)) return res.status(400).json({error:'Welcome image must be an HTTP or HTTPS URL.'});
      }
      next.welcomeImage = body.welcomeImage;
    }
    if (body.roleIds === null || (Array.isArray(body.roleIds) && body.roleIds.length <= 1 && body.roleIds.every(id => typeof id === 'string' && /^\d{17,20}$/.test(id)))) {
      const ids = body.roleIds || [];
      if (ids.length) {
        const bot = await botMemberAndRoles(req.guild.id), role = bot.roles.find(r => r.id === ids[0]);
        if ((bot.permissions & 268435456n) !== 268435456n || !role || role.managed || role.position >= bot.topPosition) return res.status(400).json({error:'Pluto must have Manage Roles and the selected role must be below its highest role.'});
      }
      next.roleIds = ids;
    }
    await db.set(key,next);
    res.json({ok:true,welcome:next});
  } catch(error) { res.status(400).json({error:'Could not save welcome configuration. Check the values and try again.'}); }
});
app.get('/api/guilds/:guildId/joinroles', requireSession, authorizeGuild, async (req,res) => {
  try { res.json({ roleIds: await db.get('guild:' + req.guild.id + ':join_roles', []) || [] }); }
  catch { res.status(500).json({ error:'Could not load join roles.' }); }
});
app.put('/api/guilds/:guildId/joinroles', requireSession, authorizeGuild, async (req,res) => {
  try {
    const ids = Array.isArray(req.body.roleIds) ? [...new Set(req.body.roleIds)] : [];
    if (ids.length > 30 || ids.some(id => typeof id !== 'string' || !/^\d{17,20}$/.test(id))) return res.status(400).json({ error:'Invalid join-role list.' });
    if (!requireUserPermission(req,res,268435456n,'You need Manage Roles to configure join roles.')) return;
    const bot = await botMemberAndRoles(req.guild.id);
    if ((bot.permissions & 268435456n) !== 268435456n) return res.status(403).json({error:'Pluto needs Manage Roles to assign join roles.'});
    const allowedRoles = new Map(bot.roles.map(role => [role.id,role]));
    for (const id of ids) {
      const role = allowedRoles.get(id);
      if (!role || role.managed || role.position >= bot.topPosition) return res.status(400).json({error:'Choose only roles below Pluto’s highest role.'});
    }
    await db.set('guild:' + req.guild.id + ':join_roles', ids);
    res.json({ ok:true, roleIds:ids });
  } catch { res.status(500).json({ error:'Could not save join roles.' }); }
});


const SUPPORT_FORUM_ID = '1578616501080952854';
const SUPPORT_ROLE_ID = '1578165025325973586';
const SUPPORT_TRANSCRIPT_ID = '1578170286090747996';
let supportChannelCache = null;
async function supportChannels() {
  if (supportChannelCache && supportChannelCache.expiresAt > Date.now()) return supportChannelCache.value;
  const [forum, transcript] = await Promise.all([
    discord('/channels/' + SUPPORT_FORUM_ID, { headers: { Authorization: 'Bot ' + BOT_TOKEN } }),
    discord('/channels/' + SUPPORT_TRANSCRIPT_ID, { headers: { Authorization: 'Bot ' + BOT_TOKEN } })
  ]);
  if (forum.type !== 15 || forum.guild_id !== transcript.guild_id) throw new Error('Pluto support channels are not configured in the same support server.');
  const roles = await discord('/guilds/' + forum.guild_id + '/roles', { headers: { Authorization: 'Bot ' + BOT_TOKEN } });
  if (!roles.some(role => role.id === SUPPORT_ROLE_ID)) throw new Error('The configured Pluto support staff role was not found in the official support server.');
  const value = { forum, transcript, guildId: forum.guild_id };
  supportChannelCache = { value, expiresAt: Date.now() + 5 * 60 * 1000 };
  return value;
}
function supportTicketKey(id) { return 'pluto:website_support:ticket:' + id; }
function supportIndexKey(userId) { return 'pluto:website_support:user:' + userId; }
async function ownedSupportTicket(userId, id) {
  const ticket = await db.get(supportTicketKey(id), null);
  return ticket && ticket.userId === userId ? ticket : null;
}
app.get('/support', (_req, res) => res.sendFile(path.join(root, 'public', 'support.html')));
app.get('/api/support/tickets', requireSession, async (req, res) => {
  try {
    await supportChannels();
    const ids = await db.get(supportIndexKey(req.session.user.id), []);
    const tickets = [];
    for (const id of ids || []) {
      const ticket = await db.get(supportTicketKey(id), null);
      if (ticket && ticket.userId === req.session.user.id) tickets.push({ id: ticket.id, title: ticket.username, userId: ticket.userId, status: ticket.status, createdAt: ticket.createdAt, updatedAt: ticket.updatedAt, messages: ticket.messages || [] });
    }
    tickets.sort((a,b) => b.updatedAt-a.updatedAt);
    res.json({ tickets });
  } catch (error) { console.error('Website support load failed:', error.message); res.status(503).json({ error: 'Pluto Support is temporarily unavailable.' }); }
});
app.post('/api/support/tickets', requireSession, async (req, res) => {
  try {
    const { forum } = await supportChannels();
    const firstMessage = String(req.body?.message || '').trim().slice(0, 3000);
    if (firstMessage.length < 3) return res.status(400).json({ error: 'Please enter a little more detail before opening a ticket.' });
    const ids = await db.get(supportIndexKey(req.session.user.id), []);
    for (const id of ids || []) {
      const existing = await db.get(supportTicketKey(id), null);
      if (existing?.status === 'open') return res.status(409).json({ error: 'You already have an open support conversation.', ticketId: id });
    }
    const id = crypto.randomUUID();
    const username = String(req.session.user.username || 'Discord user').slice(0, 80);
    const ticket = { id, userId: req.session.user.id, username, threadId: null, status: 'open', createdAt: Date.now(), updatedAt: Date.now(), messages: [{ id: crypto.randomUUID(), authorId: req.session.user.id, author: username, content: firstMessage, createdAt: Date.now(), visibility: 'public' }] };
    const created = await discord('/channels/' + forum.id + '/threads', { method: 'POST', headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: username, message: { content: '<@&' + SUPPORT_ROLE_ID + '> **New website support request**', allowed_mentions: { parse: [], roles: [SUPPORT_ROLE_ID] }, embeds: [{ title: 'Website Support Ticket', color: 0x8666cb, fields: [{ name: 'Ticket ID', value: id }, { name: 'Discord user', value: username + ' (' + req.session.user.id + ')' }, { name: 'Status', value: 'Open' }, { name: 'Website conversation', value: BASE_URL + '/support' }, ], description: firstMessage, footer: { text: 'Reply in this forum thread to respond to the user. Use ?mesage or ?message for staff-only notes.' }, timestamp: new Date().toISOString() }] } }) });
    ticket.threadId = created.id;
    await db.set('pluto:website_support:thread:' + created.id, id);
    await db.set(supportTicketKey(id), ticket);
    await db.set(supportIndexKey(req.session.user.id), [...new Set([...(ids || []), id])]);
    res.status(201).json({ ticket: { id, status: 'open', messages: ticket.messages } });
  } catch (error) { console.error('Website support ticket creation failed:', error.message); res.status(502).json({ error: 'Pluto could not open your support ticket. Please try again.' }); }
});
app.post('/api/support/tickets/:id/messages', requireSession, async (req, res) => {
  try {
    const ticket = await ownedSupportTicket(req.session.user.id, req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Support ticket not found.' });
    if (ticket.status !== 'open') return res.status(409).json({ error: 'This ticket is closed. Reopen it to continue.' });
    const content = String(req.body?.message || '').trim().slice(0, 3000);
    if (!content) return res.status(400).json({ error: 'Message cannot be empty.' });
    const sent = await discord('/channels/' + ticket.threadId + '/messages', { method: 'POST', headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: '**' + ticket.username.replace(/[*_~`]/g, '') + '**\n' + content, allowed_mentions: { parse: [] } }) });
    const message = { id: sent.id, authorId: ticket.userId, author: ticket.username, content, createdAt: Date.now(), visibility: 'public' };
    ticket.messages.push(message); ticket.updatedAt = Date.now();
    await db.set(supportTicketKey(ticket.id), ticket);
    res.json({ message });
  } catch (error) { console.error('Website support message failed:', error.message); res.status(502).json({ error: 'Your message could not be sent. Please try again.' }); }
});
app.post('/api/support/tickets/:id/close', requireSession, async (req, res) => {
  try {
    const ticket = await ownedSupportTicket(req.session.user.id, req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Support ticket not found.' });
    if (ticket.status === 'closed') return res.json({ ok: true });
    const channels = await supportChannels();
    const transcript = 'PLUTO WEBSITE SUPPORT TRANSCRIPT\nTicket: ' + ticket.id + '\nUser: ' + ticket.username + ' (' + ticket.userId + ')\nStatus: Closed\n\n' + (ticket.messages || []).map(m => '[' + new Date(m.createdAt).toISOString() + '] ' + m.author + ': ' + m.content).join('\n');
    const form = new FormData();
    form.append('payload_json', JSON.stringify({ content: '**Website support ticket closed** · ' + ticket.username + ' · `' + ticket.id + '`' }));
    form.append('files[0]', new Blob([transcript], { type: 'text/plain' }), 'pluto-support-' + ticket.id + '.txt');
    const transcriptResponse = await fetch(API + '/channels/' + channels.transcript.id + '/messages', { method: 'POST', headers: { Authorization: 'Bot ' + BOT_TOKEN }, body: form });
    if (!transcriptResponse.ok) throw new Error('Discord could not deliver the support transcript (' + transcriptResponse.status + ').');
    await discord('/channels/' + ticket.threadId, { method: 'PATCH', headers: { Authorization: 'Bot ' + BOT_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true, locked: true }) });
    ticket.status = 'closed'; ticket.updatedAt = Date.now(); await db.set(supportTicketKey(ticket.id), ticket);
    res.json({ ok: true });
  } catch (error) { console.error('Website support close failed:', error.message); res.status(502).json({ error: 'Could not close this ticket yet.' }); }
});

registerRobloxManagementRoutes(app, { db, requireSession, authorizeGuild, verifySecret: VERIFY_SECRET, discord, botToken: BOT_TOKEN });

app.get('/apply', (_req, res) => res.sendFile(path.join(root, 'public', 'apply.html')));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get(/.*/, (_req, res) => res.sendFile(path.join(root, 'public', 'index.html')));
app.listen(PORT, '0.0.0.0', () => console.log('Pluto Dashboard listening on port ' + PORT));
