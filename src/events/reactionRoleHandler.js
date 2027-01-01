import { PermissionsBitField } from 'discord.js';
async function resolveReaction(reaction) {
  if (reaction.partial) await reaction.fetch();
  if (reaction.message?.partial) await reaction.message.fetch();
  return reaction;
}
export async function handleReactionRole(reaction, user, client, action) {
  if (user?.bot) return;
  await resolveReaction(reaction);
  const guild = reaction.message?.guild;
  if (!guild) return;
  const saved = (await client.db.get('guild:' + guild.id + ':reaction_roles', {})) || {};
  const mappings = saved[reaction.message.id] || [];
  const emojiKey = reaction.emoji.id ? 'id:' + reaction.emoji.id : 'name:' + reaction.emoji.name;
  const mapping = mappings.find(item => item.emojiKey === emojiKey);
  if (!mapping) return;
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member || member.user.bot) return;
  const role = await guild.roles.fetch(mapping.roleId).catch(() => null);
  if (!role || role.managed || role.id === guild.id) return;
  const botMember = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
  if (!botMember?.permissions.has(PermissionsBitField.Flags.ManageRoles) || role.position >= botMember.roles.highest.position) return;
  if (action === 'add') {
    if (!member.roles.cache.has(role.id)) await member.roles.add(role, 'Pluto reaction role');
  } else if (member.roles.cache.has(role.id)) {
    await member.roles.remove(role, 'Pluto reaction role removed');
  }
}
