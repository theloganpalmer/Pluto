import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('removerole').setDescription('Remove a role from a member')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addUserOption(o => o.setName('user').setDescription('Member to update').setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('Role to remove').setRequired(true)),
  category: 'Moderation',
  async execute(interaction) {
    const target = await interaction.guild.members.fetch(interaction.options.getUser('user', true).id).catch(() => null);
    const role = interaction.options.getRole('role', true);
    const me = interaction.guild.members.me;
    if (!target) return interaction.reply({ content: 'That member is no longer in this server.', flags: MessageFlags.Ephemeral });
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({ content: 'You need Manage Roles.', flags: MessageFlags.Ephemeral });
    if (!me?.permissions.has(PermissionFlagsBits.ManageRoles) || role.managed || role.position >= me.roles.highest.position) return interaction.reply({ content: 'Pluto cannot manage that role. Check Pluto\'s Manage Roles permission and role hierarchy.', flags: MessageFlags.Ephemeral });
    await target.roles.remove(role, `Removed by ${interaction.user.tag} via Pluto /removerole`);
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Role Removed').setDescription(`Removed ${role} from ${target}.`).setFooter({ text: 'Pluto ✦' })], flags: MessageFlags.Ephemeral });
  },
};