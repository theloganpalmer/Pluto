import { Events, PermissionFlagsBits } from 'discord.js';
export default {
  name: Events.GuildMemberAdd,
  once: false,
  async execute(member) {
    try {
      const roles = (await member.client.db.get(`guild:${member.guild.id}:join_roles`, [])) || [];
      if (!roles.length) return;
      const me = member.guild.members.me;
      if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) return;
      for (const roleId of roles) {
        const role = member.guild.roles.cache.get(roleId) || await member.guild.roles.fetch(roleId).catch(() => null);
        if (!role || role.managed || role.position >= me.roles.highest.position) continue;
        await member.roles.add(role, 'Automatic join role configured with Pluto').catch(() => {});
      }
    } catch (error) {
      console.error('Pluto join-role assignment failed:', error);
    }
  },
};