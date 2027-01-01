import { PermissionsBitField } from 'discord.js';

const blockedRolePermissions = [
  PermissionsBitField.Flags.Administrator,
  PermissionsBitField.Flags.ManageGuild,
  PermissionsBitField.Flags.ManageRoles,
  PermissionsBitField.Flags.ManageChannels,
  PermissionsBitField.Flags.ManageWebhooks,
  PermissionsBitField.Flags.BanMembers,
  PermissionsBitField.Flags.KickMembers,
  PermissionsBitField.Flags.ModerateMembers,
];

async function resolveReaction(reaction) {
  if (reaction.partial) await reaction.fetch();
  if (reaction.message?.partial) await reaction.message.fetch();
  return reaction;
}

export async function handleReactionRole(reaction, user, client, action) {
  if (user?.bot || !client?.db?.get) return;
  let stage = 'resolve-reaction';
  try {
    await resolveReaction(reaction);
    const message = reaction.message;
    const guild = message?.guild;
    if (!guild?.members?.fetch || !guild?.roles?.fetch) {
      console.warn('[Reaction Roles] Ignored reaction without an available guild/member/role manager.', { guildId: guild?.id, messageId: message?.id, action });
      return;
    }

    stage = 'load-mappings';
    const saved = (await client.db.get('guild:' + guild.id + ':reaction_roles', {})) || {};
    const mappings = Array.isArray(saved[message.id]) ? saved[message.id] : [];
    const emojiKey = reaction.emoji.id ? 'id:' + reaction.emoji.id : 'name:' + reaction.emoji.name;
    const mapping = mappings.find(item => item.emojiKey === emojiKey);
    if (!mapping) return;

    stage = 'fetch-member';
    const member = await guild.members.fetch({ user: user.id, force: true }).catch(error => {
      console.warn('[Reaction Roles] Could not fetch reacting member:', error.message);
      return null;
    });
    if (!member || member.user.bot) return;

    stage = 'fetch-role';
    const role = await guild.roles.fetch(mapping.roleId).catch(error => {
      console.warn('[Reaction Roles] Could not fetch mapped role:', error.message);
      return null;
    });
    if (!role || role.managed || role.id === guild.id) return;
    if (blockedRolePermissions.some(permission => role.permissions.has(permission))) return;

    stage = 'check-bot-permissions';
    const botMember = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
    if (!botMember?.permissions?.has(PermissionsBitField.Flags.ManageRoles) || !botMember.roles?.highest || role.position >= botMember.roles.highest.position) {
      console.warn('[Reaction Roles] Assignment blocked by bot permissions or role hierarchy.', { guildId: guild.id, roleId: role.id, rolePosition: role.position, botHighestRolePosition: botMember?.roles?.highest?.position, canManageRoles: Boolean(botMember?.permissions?.has(PermissionsBitField.Flags.ManageRoles)) });
      return;
    }

    stage = action === 'add' ? 'assign-role' : 'remove-role';
    if (action === 'add') {
      if (!member.roles.cache.has(role.id)) await member.roles.add(role, 'Pluto reaction role');
    } else if (member.roles.cache.has(role.id)) {
      await member.roles.remove(role, 'Pluto reaction role removed');
    }
  } catch (error) {
    console.error('[Reaction Roles] Handler failed at stage ' + stage + ':', error.stack || error);
    throw error;
  }
}
