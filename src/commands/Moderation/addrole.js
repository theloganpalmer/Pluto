import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { EmbedBuilder } from 'discord.js';
const BRAND = 0xA78BFA;
export default {
  data: new SlashCommandBuilder().setName('addrole').setDescription('Create a new server role')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addStringOption(o => o.setName('name').setDescription('Name for the new role').setMaxLength(100).setRequired(true))
    .addStringOption(o => o.setName('color').setDescription('Optional hex color, such as #A78BFA').setMaxLength(7))
    .addBooleanOption(o => o.setName('hoist').setDescription('Display members separately'))
    .addBooleanOption(o => o.setName('mentionable').setDescription('Allow members to mention this role')),
  category: 'Moderation',
  async execute(interaction) {
    const guild = interaction.guild;
    if (!guild) return interaction.reply({ content: 'Use this command in a server.', flags: MessageFlags.Ephemeral });
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({ content: 'You need Manage Roles.', flags: MessageFlags.Ephemeral });
    const me = guild.members.me;
    if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) return interaction.reply({ content: 'Pluto needs Manage Roles to create roles.', flags: MessageFlags.Ephemeral });
    const name = interaction.options.getString('name', true).trim();
    const rawColor = interaction.options.getString('color');
    let color;
    if (rawColor) {
      if (!/^#?[0-9a-fA-F]{6}$/.test(rawColor)) return interaction.reply({ content: 'Enter a valid six-digit hex color, such as #A78BFA.', flags: MessageFlags.Ephemeral });
      color = parseInt(rawColor.replace('#', ''), 16);
    }
    const role = await guild.roles.create({
      name, color, hoist: interaction.options.getBoolean('hoist') ?? false,
      mentionable: interaction.options.getBoolean('mentionable') ?? false,
      reason: `Created by ${interaction.user.tag} via Pluto /addrole`,
    });
    const embed = new EmbedBuilder().setColor(BRAND).setTitle('Role Created').setDescription(`Created ${role} (${role.name}).`).setFooter({ text: 'Pluto ✦' }).setTimestamp();
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};