import crypto from 'node:crypto';
import { SlashCommandBuilder, MessageFlags, PermissionsBitField } from 'discord.js';

const connectionKey = guildId => 'pluto:roblox-group-connection:' + guildId;
const managementKey = guildId => 'pluto:roblox-management:' + guildId;
const validId = value => /^\d{1,20}$/.test(String(value || '')) && BigInt(value) > 0n;

function decryptToken(stored) {
  const secret = process.env.VERIFICATION_OAUTH_SECRET || '';
  if (secret.length < 32) throw new Error('Roblox OAuth encryption is not configured.');
  const key = crypto.scryptSync(secret, 'pluto-roblox-group-oauth-v1', 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(stored.iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(stored.tag, 'base64url'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(stored.data, 'base64url')), decipher.final()]).toString('utf8'));
}
function encryptToken(value) {
  const secret = process.env.VERIFICATION_OAUTH_SECRET || '';
  const key = crypto.scryptSync(secret, 'pluto-roblox-group-oauth-v1', 32);
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { version: 1, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), data: data.toString('base64url') };
}
async function groupToken(record, persist) {
  const token = decryptToken(record.token);
  if (token.expiresAt < Date.now() + 60000) {
    if (!token.refreshToken) throw new Error('Roblox authorization expired. Reconnect the account in the dashboard.');
    const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refreshToken, client_id: process.env.ROBLOX_CLIENT_ID, client_secret: process.env.ROBLOX_CLIENT_SECRET });
    const response = await fetch('https://apis.roblox.com/oauth/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    const refreshed = await response.json().catch(() => ({}));
    if (!response.ok || !refreshed.access_token) throw new Error('Roblox authorization expired. Reconnect the account in the dashboard.');
    token.accessToken = refreshed.access_token;
    token.refreshToken = refreshed.refresh_token || token.refreshToken;
    token.expiresAt = Date.now() + Number(refreshed.expires_in || 900) * 1000;
    record.token = encryptToken(token);
    if (typeof persist === 'function') await persist(record);
  }
  return token.accessToken;
}
async function robloxFetch(path, accessToken, options = {}) {
  const response = await fetch('https://apis.roblox.com' + path, { ...options, headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.errors?.[0]?.message || ('Roblox API error ' + response.status));
  return data;
}
async function membershipIdFor(groupId, userId, accessToken) {
  const filter = encodeURIComponent("user == 'users/" + userId + "'");
  const result = await robloxFetch('/cloud/v2/groups/' + groupId + '/memberships?maxPageSize=10&filter=' + filter, accessToken);
  const membership = result.groupMemberships?.[0];
  const resourcePath = membership?.path || membership?.name || '';
  const marker = '/memberships/';
  const markerIndex = String(resourcePath).lastIndexOf(marker);
  const membershipId = markerIndex >= 0 ? String(resourcePath).slice(markerIndex + marker.length) : '';
  if (!membership || !membershipId || membershipId.includes('/')) {
    throw new Error('That Roblox user is not a member of the connected group, or Roblox did not return a membership ID.');
  }
  return membershipId;
}

export default {
  data: new SlashCommandBuilder().setName('robloxrank').setDescription('Promote or demote a Roblox group member')
    .addStringOption(o => o.setName('username').setDescription('Roblox username or user ID').setMaxLength(40).setRequired(true))
    .addStringOption(o => o.setName('role_id').setDescription('Destination Roblox group role ID').setMaxLength(100).setRequired(true)),
  category: 'Moderation',
  async execute(interaction, _config, client) {
    const guildId = interaction.guildId, username = interaction.options.getString('username', true).replace(/^@/, ''), roleId = interaction.options.getString('role_id', true);
    const management = await client.db.get(managementKey(guildId), { ranking: { allowedDiscordRoleIds: [] }, roleBinds: [], audit: [] });
    const allowedRoles = management.ranking?.allowedDiscordRoleIds || [];
    const hasConfiguredRole = Boolean(interaction.member?.roles?.cache?.some(role => allowedRoles.includes(role.id)));
    const hasPermission = Boolean(interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild) || interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageRoles));
    if (allowedRoles.length ? !hasConfiguredRole : !hasPermission) {
      return interaction.reply({ content: allowedRoles.length ? 'Your Discord roles are not allowed to use the Roblox Ranking Center.' : 'You need Manage Server or Manage Roles to use Roblox ranking.', flags: MessageFlags.Ephemeral });
    }
    const record = await client.db.get(connectionKey(guildId), null);
    if (!record?.groupId || !record.token) return interaction.reply({ content: 'Connect a Roblox account and group in the Pluto Dashboard first.', flags: MessageFlags.Ephemeral });
    const role = (record.roles || []).find(item => String(item.id) === String(roleId));
    if (!role) return interaction.reply({ content: 'That Roblox role ID is not in the connected group role list. Refresh group roles in the dashboard.', flags: MessageFlags.Ephemeral });
    if (interaction._isPrefixCommand) await interaction.reply({ content: 'Updating the Roblox group rank…' });
    else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      let userId = username;
      if (!validId(userId)) {
        const lookup = await fetch('https://users.roblox.com/v1/usernames/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }) });
        const result = await lookup.json().catch(() => ({}));
        userId = String(result.data?.[0]?.id || '');
        if (!validId(userId)) return interaction.editReply({ content: 'Roblox could not find that username.' });
      }
      const accessToken = await groupToken(record, updated => client.db.set(connectionKey(guildId), updated));
      const membershipId = await membershipIdFor(record.groupId, userId, accessToken);
      const assignment = await robloxFetch('/cloud/v2/groups/' + record.groupId + '/memberships/' + encodeURIComponent(membershipId) + ':assignRole', accessToken, { method: 'POST', body: JSON.stringify({ role: 'groups/' + record.groupId + '/roles/' + role.id }) });
      await client.db.set(connectionKey(guildId), record);
      const link = await client.db.get('pluto:roblox-link:roblox:' + userId, null);
      const assignedRoleIds = new Set((assignment.roles?.length ? assignment.roles : [role.id]).filter(Boolean).map(value => String(value).split('/').filter(Boolean).at(-1)));
      for (const bind of management.roleBinds || []) {
        if (!link?.discordId) break;
        const method = assignedRoleIds.has(String(bind.robloxRoleId)) ? 'PUT' : 'DELETE';
        const response = await fetch('https://discord.com/api/v10/guilds/' + guildId + '/members/' + link.discordId + '/roles/' + bind.discordRoleId, { method, headers: { Authorization: 'Bot ' + (process.env.DISCORD_TOKEN || process.env.TOKEN) } });
        if (!response.ok && response.status !== 404) console.warn('[Roblox Rank] Discord role bind update failed:', response.status);
      }
      management.staff ||= {};
      const staff = management.staff[userId] || { warnings: [], notes: [], rankHistory: [] };
      staff.rankHistory ||= [];
      staff.rankHistory.unshift({ roleId: String(role.id), roleName: role.name, changedAt: new Date().toISOString(), changedBy: interaction.user.id, source: 'discord' });
      management.staff[userId] = staff;
      management.audit ||= [];
      management.audit.unshift({ id: crypto.randomUUID(), action: 'rank_changed', detail: 'Assigned ' + role.name + ' to Roblox user ' + userId + '.', actor: interaction.user.id, at: new Date().toISOString() });
      management.audit = management.audit.slice(0, 200);
      await client.db.set(managementKey(guildId), management);
      return interaction.editReply({ content: 'Updated Roblox user ' + username + ' to **' + role.name + '** in **' + (record.groupName || 'the connected group') + '**.' });
    } catch (error) {
      console.error('[Roblox Rank Command]', error);
      return interaction.editReply({ content: 'Could not update the Roblox rank: ' + String(error.message || 'Unknown error').slice(0, 300) });
    }
  }
};
