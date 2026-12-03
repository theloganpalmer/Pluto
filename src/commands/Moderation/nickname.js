import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('nickname').setDescription('Change a member nickname')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
    .addUserOption(o => o.setName('user').setDescription('Member to update').setRequired(true))
    .addStringOption(o => o.setName('nickname').setDescription('New nickname, leave blank to reset').setMaxLength(32).setRequired(true)),
  category: 'Moderation',
  async execute(interaction) {
    const target = await interaction.guild.members.fetch(interaction.options.getUser('user', true).id).catch(() => null);
    if (!target) return interaction.reply({ content: 'That member is not in this server.', flags: MessageFlags.Ephemeral });
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageNicknames)) return interaction.reply({ content: 'You need Manage Nicknames.', flags: MessageFlags.Ephemeral });
    const me = interaction.guild.members.me;
    if (!me?.permissions.has(PermissionFlagsBits.ManageNicknames) || target.id === interaction.guild.ownerId || target.roles.highest.position >= me.roles.highest.position) return interaction.reply({ content: 'Pluto cannot change that member\'s nickname because of permissions or role hierarchy.', flags: MessageFlags.Ephemeral });
    const nickname = interaction.options.getString('nickname', true).trim();
    await target.setNickname(nickname || null, `Changed by ${interaction.user.tag} via Pluto /nickname`);
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Nickname Updated').setDescription(`Updated ${target}'s nickname to **${nickname || target.user.username}**.`).setFooter({ text: 'Pluto ✦' })], flags: MessageFlags.Ephemeral });
  },
};