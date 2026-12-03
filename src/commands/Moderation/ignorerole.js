import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('ignorerole').setDescription('Prevent a role from sending messages in text channels')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addRoleOption(o => o.setName('role').setDescription('Role to restrict').setRequired(true)),
  category: 'Moderation',
  async execute(interaction) {
    const guild = interaction.guild, role = interaction.options.getRole('role', true), me = guild.members.me;
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({ content: 'You need Manage Roles.', flags: MessageFlags.Ephemeral });
    if (!me?.permissions.has(PermissionFlagsBits.ManageRoles) || role.managed || role.position >= me.roles.highest.position) return interaction.reply({ content: 'Pluto cannot edit that role. Check its Manage Roles permission and role hierarchy.', flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const channels = await guild.channels.fetch();
    let updated = 0, failed = 0;
    for (const channel of channels.values()) {
      if (!channel || channel.isThread?.() || !channel.isTextBased?.() || !channel.permissionOverwrites?.edit) continue;
      try {
        await channel.permissionOverwrites.edit(role, {
          SendMessages: false, SendMessagesInThreads: false,
          CreatePublicThreads: false, CreatePrivateThreads: false,
        }, { reason: `Restricted by ${interaction.user.tag} via Pluto /ignorerole` });
        updated++;
      } catch { failed++; }
    }
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Role Restricted').setDescription(`Applied communication restrictions for ${role} in **${updated}** text channels.\nFailed: **${failed}**.\n\nExisting channel-specific permission overrides may still affect the result.`).setFooter({ text: 'Pluto ✦' })] });
  },
};