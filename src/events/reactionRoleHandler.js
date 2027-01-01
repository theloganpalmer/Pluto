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
  await resolveReaction(reaction);
  const guild = reaction.message?.guild;
  if (!guild?.members?.fetch || !guild?.roles?.fetch) return;

  const saved = (await client.db.get('guild:' + guild.id + ':reaction_roles', {})) || {};
  const mappings = Array.isArray(saved[reaction.message.id]) ? saved[reaction.message.id] : [];
  const emojiKey = reaction.emoji.id ? 'id:' + reaction.emoji.id : 'name:' + reaction.emoji.name;
  const mapping = mappings.find(item => item.emojiKey === emojiKey);
  if (!mapping) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member || member.user.bot) return;

  const role = await guild.roles.fetch(mapping.roleId).catch(() => null);
  if (!role || role.managed || role.id === guild.id) return;
  if (blockedRolePermissions.some(permission => role.permissions.has(permission))) return;

  const botMember = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
  if (!botMember?.permissions?.has(PermissionsBitField.Flags.ManageRoles) || !botMember.roles?.highest || role.position >= botMember.roles.highest.position) return;

  if (action === 'add') {
    if (!member.roles.cache.has(role.id)) await member.roles.add(role, 'Pluto reaction role');
  } else if (member.roles.cache.has(role.id)) {
    await member.roles.remove(role, 'Pluto reaction role removed');
  }
}
