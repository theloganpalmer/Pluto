import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('role').setDescription('Manage member roles')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand(s => s.setName('user').setDescription('Give a role to one member')
      .addUserOption(o => o.setName('user').setDescription('Member').setRequired(true))
      .addRoleOption(o => o.setName('role').setDescription('Role to give').setRequired(true)))
    .addSubcommand(s => s.setName('all').setDescription('Give a role to every human member in this server')
      .addRoleOption(o => o.setName('role').setDescription('Role to give').setRequired(true))),
  category: 'Moderation',
  async execute(interaction) {
    const guild = interaction.guild;
    if (!guild) return interaction.editReply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.editReply({ content: 'You need Manage Roles.', flags: MessageFlags.Ephemeral });
    const role = interaction.options.getRole('role', true);
    const me = guild.members.me;
    if (!me?.permissions.has(PermissionFlagsBits.ManageRoles) || role.managed || role.position >= me.roles.highest.position) return interaction.editReply({ content: 'Pluto cannot assign that role. Check its Manage Roles permission and role hierarchy.', flags: MessageFlags.Ephemeral });
    if (interaction.options.getSubcommand() === 'user') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const target = await guild.members.fetch(interaction.options.getUser('user', true).id).catch(() => null);
      if (!target) return interaction.editReply({ content: 'That member is not in this server.', flags: MessageFlags.Ephemeral });
      if (target.id === guild.ownerId || target.roles.highest.position >= me.roles.highest.position) return interaction.editReply({ content: 'That member is above Pluto in the role hierarchy.', flags: MessageFlags.Ephemeral });
      await target.roles.add(role, `Assigned by ${interaction.user.tag} via Pluto /role user`);
      return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Role Assigned').setDescription(`Gave ${role} to ${target}.`).setFooter({ text: 'Pluto ✦' })], flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const members = await guild.members.fetch();
    const targets = members.filter(m => !m.user.bot && !m.roles.cache.has(role.id) && m.id !== guild.ownerId && m.roles.highest.position < me.roles.highest.position);
    let assigned = 0, failed = 0;
    const list = Array.from(targets.values());
    for (let i = 0; i < list.length; i += 10) {
      const results = await Promise.allSettled(list.slice(i, i + 10).map(m => m.roles.add(role, 'Bulk role assignment by Pluto /role all')));
      assigned += results.filter(r => r.status === 'fulfilled').length;
      failed += results.filter(r => r.status === 'rejected').length;
    }
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Bulk Role Assignment Complete').setDescription(`Role: ${role}\nAssigned: **${assigned}**\nSkipped or failed: **${failed}**\n\nBots, members above Pluto, the server owner, and members who already had the role were skipped.`).setFooter({ text: 'Pluto ✦' })] });
  },
};