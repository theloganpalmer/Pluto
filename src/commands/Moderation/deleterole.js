import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('deleterole').setDescription('Delete a server role')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addRoleOption(o => o.setName('role').setDescription('Role to delete').setRequired(true)),
  category: 'Moderation',
  async execute(interaction) {
    const role = interaction.options.getRole('role', true);
    const me = interaction.guild.members.me;
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({ content: 'You need Manage Roles.', flags: MessageFlags.Ephemeral });
    if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({ content: 'Pluto needs Manage Roles.', flags: MessageFlags.Ephemeral });
    if (role.managed || role.position >= me.roles.highest.position) return interaction.reply({ content: 'Pluto cannot delete that role because it is managed or above Pluto in the role hierarchy.', flags: MessageFlags.Ephemeral });
    const name = role.name;
    await role.delete(`Deleted by ${interaction.user.tag} via Pluto /deleterole`);
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Role Deleted').setDescription(`Deleted **${name}**.`).setFooter({ text: 'Pluto ✦' })], flags: MessageFlags.Ephemeral });
  },
};