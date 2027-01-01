import crypto from 'node:crypto';

const json = (res, status, body) => res.status(status).json(body);
const validId = value => /^\d{1,20}$/.test(String(value || '')) && BigInt(value) > 0n;
const safeText = (value, max = 500) => String(value ?? '').trim().slice(0, max);

export function registerRobloxManagementRoutes(app, { db, requireSession, authorizeGuild, verifySecret, discord, botToken }) {
  const prefix = '/api/guilds/:guildId/roblox';
  const encryptionKey = crypto.scryptSync(verifySecret, 'pluto-roblox-group-oauth-v1', 32);
  const encrypt = value => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return { version: 1, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), data: data.toString('base64url') };
  };
  const decrypt = stored => {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(stored.iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(stored.tag, 'base64url'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(stored.data, 'base64url')), decipher.final()]).toString('utf8'));
  };
  const connectionFor = guildId => db.get('pluto:roblox-group-connection:' + guildId, null);
  async function accessFor(guildId) {
    const record = await connectionFor(guildId);
    if (!record?.groupId || !record?.token) throw new Error('Connect a Roblox account and group first.');
    const token = decrypt(record.token);
    if (token.expiresAt < Date.now() + 60000) {
      if (!token.refreshToken) throw new Error('Roblox authorization expired. Reconnect your Roblox account.');
      const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refreshToken, client_id: process.env.ROBLOX_CLIENT_ID, client_secret: process.env.ROBLOX_CLIENT_SECRET });
      const response = await fetch('https://apis.roblox.com/oauth/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form });
      const refreshed = await response.json().catch(() => ({}));
      if (!response.ok || !refreshed.access_token) throw new Error('Roblox authorization expired. Reconnect your Roblox account.');
      token.accessToken = refreshed.access_token;
      token.refreshToken = refreshed.refresh_token || token.refreshToken;
      token.expiresAt = Date.now() + Number(refreshed.expires_in || 900) * 1000;
      record.token = encrypt(token);
      await db.set('pluto:roblox-group-connection:' + guildId, record);
    }
    return { record, token: token.accessToken };
  }
  async function roblox(guildId, endpoint, options = {}) {
    const { token } = await accessFor(guildId);
    const response = await fetch('https://apis.roblox.com' + endpoint, {
      ...options,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.message || body?.errors?.[0]?.message || ('Roblox API returned ' + response.status));
    return body;
  }
  async function membershipFor(guildId, groupId, userId) {
    const filter = encodeURIComponent("user == 'users/" + userId + "'");
    const result = await roblox(guildId, '/cloud/v2/groups/' + groupId + '/memberships?maxPageSize=10&filter=' + filter);
    const membership = result.groupMemberships?.[0];
    const resourcePath = membership?.path || membership?.name || '';
    const marker = '/memberships/';
    const markerIndex = String(resourcePath).lastIndexOf(marker);
    const membershipId = markerIndex >= 0 ? String(resourcePath).slice(markerIndex + marker.length) : '';
    if (!membership || !membershipId || membershipId.includes('/')) {
      throw new Error('That Roblox user is not a member of the connected group, or Roblox did not return a membership ID.');
    }
    return { membership, membershipId };
  }
  const dataKey = guildId => 'pluto:roblox-management:' + guildId;
  const defaults = () => ({
    activity: { enabled: false, quotaMinutes: 120, minimumRank: 2, heartbeatSeconds: 60, integrationKeyHash: null },
    applications: { enabled: false, title: 'Staff Application', description: '', questions: [], minimumRank: 0, autoRankRoleId: null, publicToken: null },
    ranking: { allowedDiscordRoleIds: [] },
    sessions: [],
    inactivityNotices: [],
    staff: {},
    roleBinds: [],
    audit: []
  });
  async function stateFor(guildId) {
    const saved = await db.get(dataKey(guildId), {});
    return { ...defaults(), ...(saved || {}), activity: { ...defaults().activity, ...(saved?.activity || {}) }, applications: { ...defaults().applications, ...(saved?.applications || {}) }, ranking: { ...defaults().ranking, ...(saved?.ranking || {}) }, staff: saved?.staff || {}, roleBinds: saved?.roleBinds || [], sessions: saved?.sessions || [], inactivityNotices: saved?.inactivityNotices || [], audit: saved?.audit || [] };
  }
  async function save(guildId, state) { await db.set(dataKey(guildId), state); }
  async function audit(guildId, state, action, detail, actor, targetRobloxUserId = null) {
    const entry = { id: crypto.randomUUID(), action, detail: safeText(detail, 300), actor: actor?.id || null, at: new Date().toISOString() };
    state.audit.unshift(entry);
    state.audit = state.audit.slice(0, 200);
    await save(guildId, state);
    const actorName = safeText(actor?.global_name || actor?.username || actor?.id || 'A staff member', 80);
    const description = safeText(detail, 900);
    const actionLabels = {
      settings_updated: 'Management settings updated',
      activity_integration_created: 'Activity integration created',
      activity_reset: 'Activity quota reset',
      inactivity_approved: 'Inactivity request approved',
      inactivity_rejected: 'Inactivity request rejected',
      inactivity_submitted: 'Leave request submitted',
      inactivity_issued: 'Staff leave notice issued',
      rank_changed: 'Roblox rank updated',
      application_accepted: 'Application accepted',
      application_rejected: 'Application rejected',
      staff_note: 'Staff note added',
      staff_warning: 'Staff warning issued',
      staff_strike: 'Staff strike issued',
      role_binds_updated: 'Role bindings updated',
      role_bind_sync: 'Role binding synchronization completed',
      session_created: 'Session created',
      session_updated: 'Session updated',
      session_cancelled: 'Session cancelled',
      session_attendance: 'Session attendance recorded'
    };
    const actionLabel = actionLabels[action] || safeText(action.replace(/_/g, ' ').replace(/^./, value => value.toUpperCase()), 90);
    const config = await db.get('guild:' + guildId + ':config', {}) || {};
    const auditChannelId = config.logging?.channels?.audit ?? config.logging?.channelId ?? config.logChannelId ?? config.modLogChannelId;
    if (auditChannelId) {
      try {
        await discord('/channels/' + auditChannelId + '/messages', {
          method: 'POST',
          headers: { Authorization: 'Bot ' + botToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ embeds: [{ title: actionLabel, description: '**Details:** ' + description + '\n**Staff member:** ' + actorName + (actor?.id ? ' (<@' + actor.id + '>)' : ''), color: 0xA78BFA, footer: { text: 'Roblox Management Audit Log' }, timestamp: entry.at }], allowed_mentions: { parse: [], users: actor?.id ? [actor.id] : [] } })
        });
      } catch (error) { console.warn('[Roblox Management] Audit log delivery failed:', error.message); }
    } else console.warn('[Roblox Management] No Audit channel is configured for guild ' + guildId + '.');
    const recipients = new Set();
    if (validId(targetRobloxUserId)) {
      const link = await db.get('pluto:roblox-link:roblox:' + String(targetRobloxUserId), null).catch(() => null);
      if (validId(link?.discordId)) recipients.add(String(link.discordId));
    }
    if (!recipients.size && validId(actor?.id)) recipients.add(String(actor.id));
    for (const recipientId of recipients) {
      try {
        const dm = await discord('/users/@me/channels', { method: 'POST', headers: { Authorization: 'Bot ' + botToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient_id: recipientId }) });
        await discord('/channels/' + dm.id + '/messages', {
          method: 'POST',
          headers: { Authorization: 'Bot ' + botToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({ embeds: [{ title: actionLabel, description: '**Details:** ' + description + '\n**Actioned by:** ' + actorName + (actor?.id ? ' (<@' + actor.id + '>)' : ''), color: 0xA78BFA, timestamp: entry.at }], allowed_mentions: { parse: [], users: actor?.id ? [actor.id] : [] } })
        });
      } catch (error) { console.warn('[Roblox Management] DM delivery failed for ' + recipientId + ':', error.message); }
    }
  }
  async function syncDiscordRolesForRobloxUser(guildId, robloxUserId, currentRoleIds) {
    const state = await stateFor(guildId);
    const link = await db.get('pluto:roblox-link:roblox:' + robloxUserId, null);
    if (!link?.discordId || !state.roleBinds.length) return { synced: 0 };
    const assignedRoleIds = new Set((Array.isArray(currentRoleIds) ? currentRoleIds : [currentRoleIds]).filter(Boolean).map(value => String(value).split('/').filter(Boolean).at(-1)));
    let synced = 0;
    for (const bind of state.roleBinds) {
      const method = assignedRoleIds.has(String(bind.robloxRoleId)) ? 'PUT' : 'DELETE';
      await discord('/guilds/' + guildId + '/members/' + link.discordId + '/roles/' + bind.discordRoleId, { method, headers: { Authorization: 'Bot ' + botToken } });
      synced++;
    }
    return { synced };
  }

  const route = (method, path, handler) => app[method](prefix + path, requireSession, authorizeGuild, async (req, res) => {
    try { await handler(req, res, req.params.guildId, req.session); }
    catch (error) { console.error('[Roblox Management]', method.toUpperCase(), path, error.message); json(res, 400, { error: error.message || 'Roblox Management request failed.' }); }
  });

  route('get', '/manage', async (_req, res, guildId) => {
    const [connection, state] = await Promise.all([connectionFor(guildId), stateFor(guildId)]);
    if (!connection?.groupId) return json(res, 409, { error: 'Connect a Roblox group first.' });
    const activityKeys = await db.list('pluto:roblox-activity:' + guildId + ':');
    const activityRows = await Promise.all(activityKeys.map(async key => db.get(key, null)));
    const activity = activityRows.filter(Boolean).sort((a,b) => (b.totalMinutes || 0) - (a.totalMinutes || 0)).slice(0, 100);
    const staff = { ...state.staff };
    for (const entry of activity) {
      const userId = String(entry.userId || '');
      if (!validId(userId)) continue;
      const profile = staff[userId] || { warnings: [], notes: [], rankHistory: [] };
      profile.warnings ||= [];
      profile.notes ||= [];
      profile.rankHistory ||= [];
      profile.username = entry.username || profile.username || null;
      profile.totalMinutes = Number(entry.totalMinutes) || 0;
      profile.weeklyMinutes = Number(entry.weeklyMinutes) || 0;
      staff[userId] = profile;
    }
    const applications = await db.get('pluto:roblox-applications:' + guildId, []);
    json(res, 200, {
      group: { id: connection.groupId, name: connection.groupName, roles: connection.roles || [] },
      settings: { activity: { ...state.activity, integrationKeyHash: undefined }, applications: state.applications, ranking: state.ranking, roleBinds: state.roleBinds },
      activity,
      applicationsList: (Array.isArray(applications) ? applications : []).slice(-100).reverse(),
      sessions: state.sessions.slice(0, 50),
      inactivityNotices: state.inactivityNotices.slice(0, 100),
      staff,
      audit: state.audit.slice(0, 30)
    });
  });

  route('put', '/settings', async (req, res, guildId, session) => {
    const state = await stateFor(guildId), body = req.body || {};
    if (body.activity && typeof body.activity === 'object') {
      const quota = Number(body.activity.quotaMinutes);
      if (Number.isFinite(quota) && quota >= 0 && quota <= 10080) state.activity.quotaMinutes = Math.floor(quota);
      if (typeof body.activity.enabled === 'boolean') state.activity.enabled = body.activity.enabled;
      const minimumRank = Number(body.activity.minimumRank);
      if (Number.isInteger(minimumRank) && minimumRank >= 1 && minimumRank <= 255) state.activity.minimumRank = minimumRank;
    }
    if (body.ranking && typeof body.ranking === 'object') {
      const allowed = body.ranking.allowedDiscordRoleIds;
      if (Array.isArray(allowed) && allowed.length <= 50 && allowed.every(validId)) state.ranking.allowedDiscordRoleIds = [...new Set(allowed.map(String))];
    }
    if (body.applications && typeof body.applications === 'object') {
      const form = body.applications;
      if (typeof form.enabled === 'boolean') state.applications.enabled = form.enabled;
      if (state.applications.enabled && !state.applications.publicToken) state.applications.publicToken = crypto.randomBytes(24).toString('base64url');
      if (typeof form.title === 'string') state.applications.title = safeText(form.title, 100);
      if (typeof form.description === 'string') state.applications.description = safeText(form.description, 1000);
      const minimumRank = Number(form.minimumRank);
      if (Number.isInteger(minimumRank) && minimumRank >= 0 && minimumRank <= 255) state.applications.minimumRank = minimumRank;
      if (Array.isArray(form.questions) && form.questions.length <= 15 && form.questions.every(q => typeof q === 'string' && safeText(q, 180))) state.applications.questions = form.questions.map(q => safeText(q, 180));
      if (form.autoRankRoleId === null || form.autoRankRoleId === '') {
        state.applications.autoRankRoleId = null;
      } else if (typeof form.autoRankRoleId === 'string' && validId(form.autoRankRoleId)) {
        const connection = await connectionFor(guildId);
        if (!(connection?.roles || []).some(role => String(role.id) === String(form.autoRankRoleId))) return json(res, 400, { error: 'Choose an automatic ranking role from the connected Roblox group.' });
        state.applications.autoRankRoleId = form.autoRankRoleId;
      }
    }
    await audit(guildId, state, 'settings_updated', 'Updated Roblox Management settings.', session.user);
    json(res, 200, { ok: true, settings: { activity: state.activity, applications: state.applications } });
  });

  route('post', '/activity/integration', async (_req, res, guildId, session) => {
    const state = await stateFor(guildId);
    const connection = await connectionFor(guildId);
    if (!connection?.groupId) return json(res, 409, { error: 'Connect a Roblox group first.' });
    const key = 'pluto_' + crypto.randomBytes(32).toString('base64url');
    state.activity.integrationKeyHash = crypto.createHash('sha256').update(key).digest('hex');
    state.activity.enabled = true;
    await audit(guildId, state, 'activity_integration_created', 'Generated a new Roblox Studio integration key.', session.user);
    json(res, 200, { key, script: buildStudioScript(guildId, connection.groupId, key, state.activity.minimumRank, state.applications.publicToken || '', process.env.DASHBOARD_URL || 'https://useplutobot.xyz') });
  });


  route('post', '/activity/:userId/reset', async (req, res, guildId, session) => {
    if (!validId(req.params.userId)) return json(res, 400, { error: 'Invalid Roblox user ID.' });
    const scope = req.body?.scope === 'all' ? 'all' : 'week';
    const key = 'pluto:roblox-activity:' + guildId + ':' + req.params.userId;
    const current = await db.get(key, null);
    if (!current) return json(res, 404, { error: 'No activity record exists for this user.' });
    if (scope === 'all') current.totalMinutes = 0;
    current.weeklyMinutes = 0;
    current.weekKey = new Date().toISOString().slice(0, 10);
    current.lastResetAt = new Date().toISOString();
    await db.set(key, current);
    const state = await stateFor(guildId);
    await audit(guildId, state, 'activity_reset', 'Reset ' + scope + ' activity for Roblox user ' + req.params.userId + '.', session.user, req.params.userId);
    json(res, 200, { ok: true, activity: current });
  });

  route('post', '/activity/inactivity', async (req, res, guildId, session) => {
    const username = safeText(req.body?.username, 40).replace(/^@/, '');
    const startDate = String(req.body?.startDate || '');
    const endDate = String(req.body?.endDate || '');
    const reason = safeText(req.body?.reason, 500);
    const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
    const type = ['inactivity', 'loa', 'time_off'].includes(req.body?.type) ? req.body.type : 'inactivity';
    if (!username || !validDate(startDate) || !validDate(endDate) || endDate < startDate || !reason) return json(res, 400, { error: 'Provide a Roblox username, valid date range and reason.' });
    if (Date.parse(startDate + 'T00:00:00Z') < Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')) return json(res, 400, { error: 'The start date cannot be in the past.' });
    const lookup = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }) });
    const result = await lookup.json().catch(() => ({}));
    const userId = String(result.data?.[0]?.id || '');
    if (!validId(userId)) return json(res, 404, { error: 'Roblox could not find that username.' });
    const state = await stateFor(guildId);
    const notice = { id: crypto.randomUUID(), userId, robloxUserId: userId, username: safeText(result.data[0].name || username, 40), type, reason, startDate, endDate, until: new Date(endDate + 'T23:59:59Z').toISOString(), status: 'pending', submittedAt: new Date().toISOString(), submittedBy: session.user.id, reviewedAt: null, reviewerId: null };
    state.inactivityNotices.unshift(notice);
    state.inactivityNotices = state.inactivityNotices.slice(0, 200);
    await audit(guildId, state, 'inactivity_submitted', (type === 'loa' ? 'LOA' : type === 'time_off' ? 'Time off' : 'Inactivity') + ' request submitted for ' + notice.username + ' from ' + startDate + ' to ' + endDate + '. Reason: ' + reason, session.user, userId);
    json(res, 201, { ok: true, notice });
  });

  route('post', '/activity/inactivity/issue', async (req, res, guildId, session) => {
    const username = safeText(req.body?.username, 40).replace(/^@/, '');
    const startDate = String(req.body?.startDate || '');
    const endDate = String(req.body?.endDate || '');
    const reason = safeText(req.body?.reason, 500);
    const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
    const type = ['inactivity', 'loa', 'time_off'].includes(req.body?.type) ? req.body.type : 'inactivity';
    if (!username || !validDate(startDate) || !validDate(endDate) || endDate < startDate || !reason) return json(res, 400, { error: 'Provide a staff username, valid date range and reason.' });
    if (Date.parse(startDate + 'T00:00:00Z') < Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')) return json(res, 400, { error: 'The start date cannot be in the past.' });
    const lookup = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }) });
    const result = await lookup.json().catch(() => ({}));
    const userId = String(result.data?.[0]?.id || '');
    if (!validId(userId)) return json(res, 404, { error: 'Roblox could not find that username.' });
    const { record } = await accessFor(guildId);
    const { membership } = await membershipFor(guildId, record.groupId, userId);
    const roleRef = membership.role?.id || membership.role?.path || membership.role || membership.roleId || '';
    const roleId = String(roleRef).split('/').filter(Boolean).at(-1);
    const groupRole = (record.roles || []).find(role => String(role.id) === roleId);
    if (!groupRole || Number(groupRole.rank) < Number((await stateFor(guildId)).activity.minimumRank || 2)) {
      return json(res, 403, { error: 'That Roblox account is not recognized as staff in the connected group.' });
    }
    const state = await stateFor(guildId);
    const now = new Date().toISOString();
    const notice = { id: crypto.randomUUID(), userId, robloxUserId: userId, username: safeText(result.data[0].name || username, 40), type, reason, startDate, endDate, until: new Date(endDate + 'T23:59:59Z').toISOString(), status: 'approved', submittedAt: now, submittedBy: session.user.id, issuedAt: now, issuedBy: session.user.id, reviewedAt: now, reviewerId: session.user.id, reviewNote: 'Issued by staff.' };
    state.inactivityNotices.unshift(notice);
    state.inactivityNotices = state.inactivityNotices.slice(0, 200);
    await audit(guildId, state, 'inactivity_issued', (type === 'loa' ? 'LOA' : type === 'time_off' ? 'Time off' : 'Inactivity') + ' notice issued for ' + notice.username + ' from ' + startDate + ' to ' + endDate + '. Reason: ' + reason, session.user, userId);
    json(res, 201, { ok: true, notice });
  });

  route('post', '/activity/inactivity/:noticeId/review', async (req, res, guildId, session) => {
    const status = String(req.body?.status || '');
    if (!['approved', 'rejected'].includes(status)) return json(res, 400, { error: 'Choose approved or rejected.' });
    const state = await stateFor(guildId);
    const notice = state.inactivityNotices.find(item => item.id === req.params.noticeId);
    if (!notice) return json(res, 404, { error: 'Inactivity notice not found.' });
    notice.status = status;
    notice.reviewedAt = new Date().toISOString();
    notice.reviewerId = session.user.id;
    notice.reviewNote = safeText(req.body?.note, 300);
    await audit(guildId, state, 'inactivity_' + status, (notice.type === 'loa' ? 'LOA' : notice.type === 'time_off' ? 'Time off' : 'Inactivity') + ' request ' + (status === 'approved' ? 'approved' : 'rejected') + ' for ' + notice.username + (notice.reviewNote ? '. Staff note: ' + notice.reviewNote : '.'), session.user, notice.robloxUserId || notice.userId);
    json(res, 200, { ok: true, notice });
  });

  route('post', '/rank', async (req, res, guildId, session) => {
    const username = safeText(req.body?.username, 40).replace(/^@/, '');
    const userId = safeText(req.body?.userId, 20);
    const roleId = safeText(req.body?.roleId, 100);
    if ((!username && !validId(userId)) || !roleId) return json(res, 400, { error: 'Enter a Roblox username or user ID and select a destination role.' });
    const state = await stateFor(guildId);
    if (state.ranking.allowedDiscordRoleIds.length) {
      const member = await discord('/guilds/' + guildId + '/members/' + session.user.id, { headers: { Authorization: 'Bot ' + botToken } });
      if (!(member.roles || []).some(id => state.ranking.allowedDiscordRoleIds.includes(String(id)))) return json(res, 403, { error: 'Your Discord roles are not allowed to use the Roblox Ranking Center.' });
    }
    const { record } = await accessFor(guildId);
    const role = (record.roles || []).find(r => String(r.id) === roleId);
    if (!role) return json(res, 400, { error: 'That role is not in the connected group role list.' });
    let targetId = userId;
    if (!targetId) {
      const lookup = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }) });
      const result = await lookup.json().catch(() => ({}));
      targetId = String(result.data?.[0]?.id || '');
      if (!validId(targetId)) return json(res, 404, { error: 'Roblox could not find that username.' });
    }
    const { membershipId } = await membershipFor(guildId, record.groupId, targetId);
    const result = await roblox(guildId, '/cloud/v2/groups/' + record.groupId + '/memberships/' + encodeURIComponent(membershipId) + ':assignRole', { method: 'POST', body: JSON.stringify({ role: 'groups/' + record.groupId + '/roles/' + roleId }) });
    await syncDiscordRolesForRobloxUser(guildId, targetId, result.roles?.length ? result.roles : [roleId]).catch(error => console.warn('[Roblox role bind sync]', error.message));
    const staff = state.staff[targetId] || { warnings: [], notes: [], rankHistory: [] };
    staff.rankHistory = staff.rankHistory || [];
    staff.rankHistory.unshift({ roleId: String(role.id), roleName: role.name, changedAt: new Date().toISOString(), changedBy: session.user.id });
    staff.rankHistory = staff.rankHistory.slice(0, 100);
    state.staff[targetId] = staff;
    await audit(guildId, state, 'rank_changed', 'Assigned ' + role.name + ' to Roblox user ' + targetId + '.', session.user, targetId);
    json(res, 200, { ok: true, userId: targetId, role, membership: result });
  });

  route('post', '/applications', async (req, res, guildId, session) => {
    const state = await stateFor(guildId);
    const body = req.body || {};
    const username = safeText(body.username, 40);
    const answers = Array.isArray(body.answers) ? body.answers.slice(0, 15).map(a => safeText(a, 1500)) : [];
    if (!username || !answers.length) return json(res, 400, { error: 'Provide the applicant username and application answers.' });
    const rows = await db.get('pluto:roblox-applications:' + guildId, []);
    const application = { id: crypto.randomUUID(), username, robloxUserId: validId(body.robloxUserId) ? String(body.robloxUserId) : null, answers, status: 'pending', submittedAt: new Date().toISOString(), reviewedAt: null, reviewerId: null, reviewerNote: '' };
    rows.push(application);
    await db.set('pluto:roblox-applications:' + guildId, rows.slice(-1000));
    await audit(guildId, state, 'application_submitted', 'Application submitted by ' + username + '.', session.user);
    json(res, 201, { application });
  });

  route('post', '/applications/:applicationId/review', async (req, res, guildId, session) => {
    const status = String(req.body?.status || '');
    if (!['accepted', 'rejected'].includes(status)) return json(res, 400, { error: 'Choose accepted or rejected.' });
    const rows = await db.get('pluto:roblox-applications:' + guildId, []);
    const item = rows.find(a => a.id === req.params.applicationId);
    if (!item) return json(res, 404, { error: 'Application not found.' });
    if (item.status !== 'pending') return json(res, 409, { error: 'This application has already been reviewed.' });

    const state = await stateFor(guildId);
    if (status === 'accepted' && state.applications.autoRankRoleId) {
      const { record } = await accessFor(guildId);
      const role = (record.roles || []).find(r => String(r.id) === String(state.applications.autoRankRoleId));
      if (!role) return json(res, 409, { error: 'The configured automatic ranking role is no longer available. Update the application settings before accepting this application.' });

      let targetId = item.robloxUserId;
      if (!targetId) {
        const lookup = await fetch('https://users.roblox.com/v1/usernames/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ usernames: [item.username], excludeBannedUsers: true })
        });
        const result = await lookup.json().catch(() => ({}));
        targetId = String(result.data?.[0]?.id || '');
      }
      if (!validId(targetId)) return json(res, 400, { error: 'Could not resolve this applicant to a Roblox account. The application remains pending.' });

      const { membershipId } = await membershipFor(guildId, record.groupId, targetId);
      const assignment = await roblox(guildId, '/cloud/v2/groups/' + record.groupId + '/memberships/' + encodeURIComponent(membershipId) + ':assignRole', {
        method: 'POST',
        body: JSON.stringify({ role: 'groups/' + record.groupId + '/roles/' + role.id })
      });
      item.robloxUserId = targetId;
      await syncDiscordRolesForRobloxUser(guildId, targetId, assignment.roles?.length ? assignment.roles : [role.id])
        .catch(error => console.warn('[Roblox application role bind sync]', error.message));

      const profile = state.staff[targetId] || { warnings: [], notes: [], rankHistory: [] };
      profile.rankHistory = profile.rankHistory || [];
      profile.rankHistory.unshift({
        roleId: String(role.id),
        roleName: role.name,
        changedAt: new Date().toISOString(),
        changedBy: session.user.id,
        source: 'application'
      });
      state.staff[targetId] = profile;
    }

    item.status = status;
    item.reviewedAt = new Date().toISOString();
    item.reviewerId = session.user.id;
    item.reviewerNote = safeText(req.body?.note, 500);
    await db.set('pluto:roblox-applications:' + guildId, rows);
    await audit(guildId, state, 'application_' + status, status + ' application from ' + item.username + (item.reviewerNote ? '. Staff note: ' + item.reviewerNote : '.'), session.user, item.robloxUserId);
    json(res, 200, { ok: true, application: item });
  });

  route('post', '/sessions', async (req, res, guildId, session) => {
    const title = safeText(req.body?.title, 100), startsAt = new Date(req.body?.startsAt);
    if (!title || !Number.isFinite(startsAt.getTime()) || startsAt.getTime() < Date.now() - 60000) return json(res, 400, { error: 'Enter a session title and a future start time.' });
    const state = await stateFor(guildId);
    const item = { id: crypto.randomUUID(), title, type: safeText(req.body?.type || 'Training', 30), startsAt: startsAt.toISOString(), host: safeText(req.body?.host || session.user.username, 80), channelId: validId(req.body?.channelId) ? String(req.body.channelId) : null, status: 'scheduled', attendees: [], createdBy: session.user.id, createdAt: new Date().toISOString() };
    state.sessions.unshift(item);
    state.sessions = state.sessions.slice(0, 100);
    await save(guildId, state);
    if (item.channelId) await discord('/channels/' + item.channelId + '/messages', { method: 'POST', headers: { Authorization: 'Bot ' + botToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ embeds: [{ title: 'Roblox ' + item.type, description: '**' + item.title + '**\nHost: ' + item.host + '\nStarts: <t:' + Math.floor(startsAt.getTime()/1000) + ':F>', color: 0xA78BFA, footer: { text: 'Pluto Roblox Management' } }] }) });
    await audit(guildId, state, 'session_created', 'Scheduled ' + title + '.', session.user);
    json(res, 201, { session: item });
  });

  route('post', '/sessions/:sessionId/attendance', async (req, res, guildId, session) => {
    const state = await stateFor(guildId), item = state.sessions.find(s => s.id === req.params.sessionId);
    if (!item) return json(res, 404, { error: 'Session not found.' });
    const username = safeText(req.body?.username, 40);
    if (!username) return json(res, 400, { error: 'Enter the attendee Roblox username.' });
    if (!item.attendees.some(a => a.username.toLowerCase() === username.toLowerCase())) item.attendees.push({ username, userId: validId(req.body?.userId) ? String(req.body.userId) : null, checkedInAt: new Date().toISOString(), checkedInBy: session.user.id });
    await audit(guildId, state, 'session_attendance', 'Recorded attendance for ' + username + ' at ' + item.title + '.', session.user, req.body?.userId);
    json(res, 200, { ok: true, attendees: item.attendees });
  });

  route('put', '/staff/:userId', async (req, res, guildId, session) => {
    if (!validId(req.params.userId)) return json(res, 400, { error: 'Invalid Roblox user ID.' });
    const state = await stateFor(guildId), id = String(req.params.userId);
    const old = state.staff[id] || { warnings: [], notes: [], rankHistory: [] };
    const action = String(req.body?.action || 'note');
    if (!['note', 'warning', 'strike'].includes(action)) return json(res, 400, { error: 'Choose note, warning or strike.' });
    const entry = { id: crypto.randomUUID(), type: action, text: safeText(req.body?.text, 500), actor: session.user.id, at: new Date().toISOString() };
    if (!entry.text) return json(res, 400, { error: 'Enter a note or reason.' });
    if (action === 'note') old.notes.unshift(entry); else old.warnings.unshift(entry);
    old[action === 'note' ? 'notes' : 'warnings'] = old[action === 'note' ? 'notes' : 'warnings'].slice(0, 100);
    state.staff[id] = old;
    await audit(guildId, state, 'staff_' + action, action + ' added for Roblox user ' + id + ': ' + entry.text, session.user, id);
    json(res, 200, { ok: true, staff: old });
  });

  route('put', '/role-binds', async (req, res, guildId, session) => {
    const rows = Array.isArray(req.body?.binds) ? req.body.binds.slice(0, 100) : null;
    if (!rows || rows.some(row => !validId(row.discordRoleId) || !validId(row.robloxRoleId))) return json(res, 400, { error: 'Each role bind needs a valid Discord role and Roblox role.' });
    if (new Set(rows.map(row => String(row.discordRoleId))).size !== rows.length || new Set(rows.map(row => String(row.robloxRoleId))).size !== rows.length) return json(res, 400, { error: 'Each Discord role and Roblox role can only appear once in the mapping list.' });
    const state = await stateFor(guildId);
    const { record } = await accessFor(guildId);
    const allowed = new Set((record.roles || []).map(role => String(role.id)));
    if (rows.some(row => !allowed.has(String(row.robloxRoleId)))) return json(res, 400, { error: 'A selected Roblox role is no longer available in this group.' });
    state.roleBinds = rows.map(row => ({ discordRoleId: String(row.discordRoleId), robloxRoleId: String(row.robloxRoleId) }));
    await audit(guildId, state, 'role_binds_updated', 'Updated Roblox to Discord role bindings.', session.user);
    json(res, 200, { ok: true, binds: state.roleBinds });
  });

  route('post', '/role-binds/sync', async (_req, res, guildId, session) => {
    const state = await stateFor(guildId), { record } = await accessFor(guildId);
    let synced = 0, skipped = 0;
    for (const bind of state.roleBinds) {
      const keys = await db.list('pluto:roblox-link:roblox:');
      for (const key of keys) {
        const link = await db.get(key, null);
        if (!link?.robloxId || !link?.discordId) continue;
        try {
          const filter = encodeURIComponent("user == 'users/" + link.robloxId + "'");
          const membershipList = await roblox(guildId, '/cloud/v2/groups/' + record.groupId + '/memberships?maxPageSize=10&filter=' + filter);
          const membership = membershipList.groupMemberships?.[0];
          const rolePaths = membership?.roles || [membership?.role].filter(Boolean);
          const hasRole = rolePaths.some(path => String(path).endsWith('/' + bind.robloxRoleId));
          const method = hasRole ? 'PUT' : 'DELETE';
          const routePath = '/guilds/' + guildId + '/members/' + link.discordId + '/roles/' + bind.discordRoleId;
          await discord(routePath, { method, headers: { Authorization: 'Bot ' + botToken } });
          if (hasRole) synced++;
        } catch { skipped++; }
      }
    }
    await audit(guildId, state, 'role_bind_sync', 'Role bind sync completed. Updated ' + synced + ', skipped ' + skipped + '.', session.user);
    json(res, 200, { ok: true, synced, skipped });
  });


  app.get('/api/roblox/apply/:guildId/:token', async (req, res) => {
    const guildId = String(req.params.guildId || '');
    if (!validId(guildId)) return json(res, 400, { error: 'Invalid application link.' });
    const state = await stateFor(guildId);
    const supplied = Buffer.from(String(req.params.token)), expected = Buffer.from(String(state.applications.publicToken || ''));
    if (!state.applications.enabled || !expected.length || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return json(res, 404, { error: 'This application form is unavailable.' });
    json(res, 200, { title: state.applications.title, description: state.applications.description, questions: state.applications.questions || [] });
  });
  app.post('/api/roblox/apply/:guildId/:token', async (req, res) => {
    try {
      const guildId = String(req.params.guildId || '');
      if (!validId(guildId)) return json(res, 400, { error: 'Invalid application link.' });
      const state = await stateFor(guildId);
      const supplied = Buffer.from(String(req.params.token)), expected = Buffer.from(String(state.applications.publicToken || ''));
      if (!state.applications.enabled || !expected.length || supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return json(res, 404, { error: 'This application form is unavailable.' });
      const username = safeText(req.body?.username, 40);
      const answers = Array.isArray(req.body?.answers) ? req.body.answers.slice(0, 15).map(a => safeText(a, 1500)) : [];
      if (!username || answers.length !== (state.applications.questions || []).length || answers.some(a => !a)) return json(res, 400, { error: 'Complete your username and every application question.' });
      let robloxUserId = validId(req.body?.robloxUserId) ? String(req.body.robloxUserId) : '';
      if (!robloxUserId) {
        const lookup = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }) });
        const result = await lookup.json().catch(() => ({}));
        robloxUserId = String(result.data?.[0]?.id || '');
      }
      if (!validId(robloxUserId)) return json(res, 400, { error: 'Roblox could not verify that username. Check the spelling and try again.' });
      if (Number(state.applications.minimumRank || 0) > 0) {
        const { record } = await accessFor(guildId);
        const { membership } = await membershipFor(guildId, record.groupId, robloxUserId);
        const rolePaths = [...(Array.isArray(membership.roles) ? membership.roles : []), ...(membership.role ? [membership.role] : [])].map(item => typeof item === 'string' ? item : item.path || item.role || '');
        const highestRank = (record.roles || [])
          .filter(role => rolePaths.some(path => String(path).endsWith('/' + role.id)))
          .reduce((highest, role) => Math.max(highest, Number(role.rank) || 0), 0);
        if (highestRank < Number(state.applications.minimumRank)) return json(res, 403, { error: 'You do not meet the minimum Roblox group rank required for this application.' });
      }
      const rows = await db.get('pluto:roblox-applications:' + guildId, []);
      rows.push({ id: crypto.randomUUID(), username, robloxUserId, answers, status: 'pending', submittedAt: new Date().toISOString(), reviewedAt: null, reviewerId: null, reviewerNote: '' });
      await db.set('pluto:roblox-applications:' + guildId, rows.slice(-1000));
      json(res, 201, { ok: true, message: 'Your application has been submitted.' });
    } catch (error) { console.error('[Roblox public application]', error.message); json(res, 500, { error: 'Could not submit your application.' }); }
  });

  const reminderTimer = setInterval(async () => {
    try {
      const keys = await db.list('pluto:roblox-management:');
      for (const key of keys) {
        const guildId = key.split(':').at(-1);
        if (!validId(guildId)) continue;
        const state = await stateFor(guildId);
        let changed = false;
        for (const item of state.sessions) {
          const start = new Date(item.startsAt).getTime();
          if (item.status === 'scheduled' && Number.isFinite(start) && start > Date.now() && start <= Date.now() + 15 * 60000 && !item.reminderSent) {
            item.reminderSent = true;
            changed = true;
            if (item.channelId) await discord('/channels/' + item.channelId + '/messages', { method: 'POST', headers: { Authorization: 'Bot ' + botToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'Reminder: the Roblox ' + item.type.toLowerCase() + ' **' + item.title + '** starts <t:' + Math.floor(start / 1000) + ':R>. Host: ' + item.host + '.' }) }).catch(() => {});
          }
          if (item.status === 'scheduled' && Number.isFinite(start) && start <= Date.now() && !item.startedNoticeSent) {
            item.status = 'in_progress';
            item.startedNoticeSent = true;
            changed = true;
            if (item.channelId) await discord('/channels/' + item.channelId + '/messages', { method: 'POST', headers: { Authorization: 'Bot ' + botToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'The Roblox ' + item.type.toLowerCase() + ' **' + item.title + '** is starting now. Host: ' + item.host + '.' }) }).catch(() => {});
          }
          if (item.status === 'in_progress' && Number.isFinite(start) && start <= Date.now() - 2 * 60 * 60 * 1000) { item.status = 'completed'; changed = true; }
        }
        if (changed) await save(guildId, state);
      }
    } catch (error) { console.warn('[Roblox session scheduler]', error.message); }
  }, 60000);
  reminderTimer.unref?.();


  app.post('/api/roblox/activity/:guildId/inactivity', async (req, res) => {
    try {
      const guildId = String(req.params.guildId || '');
      if (!validId(guildId)) return json(res, 400, { error: 'Invalid server ID.' });
      const state = await stateFor(guildId);
      const supplied = String(req.headers['x-pluto-key'] || '');
      const hash = crypto.createHash('sha256').update(supplied).digest('hex');
      const expected = String(state.activity.integrationKeyHash || '');
      if (!state.activity.enabled || !expected || hash.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(expected))) return json(res, 401, { error: 'Invalid integration key.' });
      const userId = String(req.body?.userId || '');
      const username = safeText(req.body?.username, 40);
      const reason = safeText(req.body?.reason, 500);
      const until = new Date(req.body?.until);
      if (!validId(userId) || !username || !reason || !Number.isFinite(until.getTime()) || until.getTime() < Date.now() || until.getTime() > Date.now() + 90 * 86400000) return json(res, 400, { error: 'Provide a valid staff user, reason and end date within 90 days.' });
      state.inactivityNotices.unshift({ id: crypto.randomUUID(), userId, username, reason, until: until.toISOString(), status: 'pending', submittedAt: new Date().toISOString(), reviewedAt: null, reviewerId: null });
      state.inactivityNotices = state.inactivityNotices.slice(0, 200);
      await save(guildId, state);
      json(res, 201, { ok: true, message: 'Inactivity notice submitted for review.' });
    } catch (error) { console.warn('[Roblox inactivity notice]', error.message); json(res, 500, { error: 'Could not submit inactivity notice.' }); }
  });

  app.post('/api/roblox/activity/:guildId/session-attendance', async (req, res) => {
    try {
      const guildId = String(req.params.guildId || '');
      if (!validId(guildId)) return json(res, 400, { error: 'Invalid server ID.' });
      const state = await stateFor(guildId);
      const supplied = String(req.headers['x-pluto-key'] || '');
      const hash = crypto.createHash('sha256').update(supplied).digest('hex');
      const expected = String(state.activity.integrationKeyHash || '');
      if (!state.activity.enabled || !expected || hash.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(expected))) return json(res, 401, { error: 'Invalid integration key.' });
      const sessionItem = state.sessions.find(item => item.id === String(req.body?.sessionId || '') && ['scheduled', 'in_progress'].includes(item.status));
      const userId = String(req.body?.userId || ''), username = safeText(req.body?.username, 40);
      if (!sessionItem || !validId(userId) || !username) return json(res, 400, { error: 'Invalid session attendance request.' });
      if (!sessionItem.attendees.some(item => item.userId === userId)) sessionItem.attendees.push({ username, userId, checkedInAt: new Date().toISOString(), source: 'roblox' });
      await save(guildId, state);
      json(res, 200, { ok: true });
    } catch (error) { console.warn('[Roblox session attendance]', error.message); json(res, 500, { error: 'Could not record session attendance.' }); }
  });

  app.post('/api/roblox/activity/:guildId/heartbeat', async (req, res) => {
    try {
      const guildId = String(req.params.guildId || '');
      if (!validId(guildId)) return json(res, 400, { error: 'Invalid server ID.' });
      const state = await stateFor(guildId);
      const supplied = String(req.headers['x-pluto-key'] || '');
      const hash = crypto.createHash('sha256').update(supplied).digest('hex');
      if (!state.activity.enabled || !state.activity.integrationKeyHash || hash.length !== String(state.activity.integrationKeyHash).length || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(String(state.activity.integrationKeyHash)))) return json(res, 401, { error: 'Invalid integration key.' });
      const playerIds = Array.isArray(req.body?.players) ? [...new Set(req.body.players.map(String).filter(validId))].slice(0, 100) : [];
      const minutes = Math.max(0, Math.min(5, Number(req.body?.minutes) || 1));
      const now = new Date().toISOString();
      for (const userId of playerIds) {
        const key = 'pluto:roblox-activity:' + guildId + ':' + userId;
        const old = await db.get(key, { userId, totalMinutes: 0, weeklyMinutes: 0, firstSeenAt: now });
        const date = new Date(); const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 6) % 7))); const weekKey = monday.toISOString().slice(0, 10); const weeklyMinutes = old.weekKey === weekKey ? (old.weeklyMinutes || 0) : 0; const username = safeText(req.body?.names?.[userId], 40) || old.username || null;
        const updated = { ...old, userId, username, totalMinutes: (old.totalMinutes || 0) + minutes, weeklyMinutes: weeklyMinutes + minutes, weekKey, lastSeenAt: now };
        await db.set(key, updated);
      }
      json(res, 200, { ok: true, recorded: playerIds.length });
    } catch (error) { console.error('[Roblox activity heartbeat]', error.message); json(res, 500, { error: 'Activity heartbeat failed.' }); }
  });
}

function stateRoleExists(_state, roleId) { return /^\d{1,20}$/.test(String(roleId || '')); }

function buildStudioScript(guildId, groupId, key, minimumRank, applicationToken, baseUrl) {
  return `-- Pluto Roblox Activity Integration
-- Place this Script in ServerScriptService. Enable HttpService in Game Settings > Security.
-- Keep this key private. Rotate it in Pluto if it is exposed.
local Players = game:GetService("Players")
local GroupService = game:GetService("GroupService")
local HttpService = game:GetService("HttpService")
local ENDPOINT = "${baseUrl}/api/roblox/activity/${guildId}/heartbeat"
local INACTIVITY_ENDPOINT = "${baseUrl}/api/roblox/activity/${guildId}/inactivity"
local ATTENDANCE_ENDPOINT = "${baseUrl}/api/roblox/activity/${guildId}/session-attendance"
local APPLICATION_ENDPOINT = "${baseUrl}/api/roblox/apply/${guildId}/${applicationToken}"
local APPLICATION_TOKEN = "${applicationToken}"
local INTEGRATION_KEY = "${key}"
local GROUP_ID = ${groupId}
local MINIMUM_RANK = ${minimumRank}
local INTERVAL_SECONDS = 60

local function getHighestGroupRank(player)
    local ok, membership = pcall(function()
        return GroupService:GetRolesInGroupAsync(player.UserId, GROUP_ID)
    end)
    if not ok or not membership or not membership.IsMember then
        return 0
    end
    local highestRank = 0
    for _, role in ipairs(membership.Roles or {}) do
        highestRank = math.max(highestRank, tonumber(role.Rank) or 0)
    end
    return highestRank
end

local function submitInactivity(player, days, reason)
    local ok, response = pcall(function()
        return HttpService:RequestAsync({
            Url = INACTIVITY_ENDPOINT,
            Method = "POST",
            Headers = { ["Content-Type"] = "application/json", ["X-Pluto-Key"] = INTEGRATION_KEY },
            Body = HttpService:JSONEncode({
                userId = tostring(player.UserId),
                username = player.Name,
                reason = reason,
                ["until"] = os.date("!%Y-%m-%dT%H:%M:%SZ", os.time() + days * 86400)
            })
        })
    end)
    if not ok or not response.Success then
        warn("[Pluto] Could not submit inactivity notice for " .. player.Name)
    end
end

local hookedPlayers = {}
local function hookPlayer(player)
    if hookedPlayers[player.UserId] then return end
    hookedPlayers[player.UserId] = true
    player.Chatted:Connect(function(message)
        local daysText, reason = string.match(message, "^/inactive%s+(%d+)%s+(.+)$")
        local days = tonumber(daysText)
        if days and days >= 1 and days <= 90 and reason then
            if getHighestGroupRank(player) >= MINIMUM_RANK then submitInactivity(player, days, reason) end
        end
        local applicationText = string.match(message, "^/apply%s+(.+)$")
        if applicationText and APPLICATION_TOKEN ~= "" then
            local answers = {}
            for answer in string.gmatch(applicationText .. "|", "(.-)|") do table.insert(answers, answer) end
            local success, response = pcall(function()
                return HttpService:RequestAsync({
                    Url = APPLICATION_ENDPOINT,
                    Method = "POST",
                    Headers = { ["Content-Type"] = "application/json" },
                    Body = HttpService:JSONEncode({ username = player.Name, userId = tostring(player.UserId), answers = answers })
                })
            end)
            if not success or not response.Success then warn("[Pluto] In-game application submission failed for " .. player.Name) end
        end
        local sessionId = string.match(message, "^/attend%s+([%w_-]+)$")
        if sessionId then
            if getHighestGroupRank(player) >= MINIMUM_RANK then
                pcall(function()
                    HttpService:RequestAsync({
                        Url = ATTENDANCE_ENDPOINT,
                        Method = "POST",
                        Headers = { ["Content-Type"] = "application/json", ["X-Pluto-Key"] = INTEGRATION_KEY },
                        Body = HttpService:JSONEncode({ sessionId = sessionId, username = player.Name, userId = tostring(player.UserId) })
                    })
                end)
            end
        end
    end)
end
Players.PlayerAdded:Connect(hookPlayer)
for _, player in ipairs(Players:GetPlayers()) do hookPlayer(player) end

local function sendHeartbeat()
    local ids = {}
    local names = {}
    for _, player in ipairs(Players:GetPlayers()) do
        if getHighestGroupRank(player) >= MINIMUM_RANK then
            local userId = tostring(player.UserId)
            table.insert(ids, userId)
            names[userId] = player.Name
        end
    end
    local ok, response = pcall(function()
        return HttpService:RequestAsync({
            Url = ENDPOINT,
            Method = "POST",
            Headers = {
                ["Content-Type"] = "application/json",
                ["X-Pluto-Key"] = INTEGRATION_KEY
            },
            Body = HttpService:JSONEncode({ players = ids, names = names, minutes = 1 })
        })
    end)
    if not ok then
        warn("[Pluto] Activity heartbeat failed: " .. tostring(response))
    elseif not response.Success then
        warn("[Pluto] Activity API returned HTTP " .. tostring(response.StatusCode))
    end
end

while true do
    sendHeartbeat()
    task.wait(INTERVAL_SECONDS)
end
`;
}
