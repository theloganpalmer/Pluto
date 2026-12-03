import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('avatar').setDescription('View a user or server avatar')
    .addSubcommand(s=>s.setName('user').setDescription('View a user avatar').addUserOption(o=>o.setName('user').setDescription('User to view').setRequired(false)))
    .addSubcommand(s=>s.setName('guild').setDescription('View this server icon')),
  async execute(interaction) {
    if (interaction.options.getSubcommand() === 'guild') {
      const url = interaction.guild.iconURL({ size: 2048 });
      if (!url) return interaction.reply({ content: 'This server does not have an icon set.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle(`${interaction.guild.name} · Server Avatar`).setImage(url).setFooter({ text: 'Pluto ✦' })] });
    }
    const user = interaction.options.getUser('user') || interaction.user;
    const url = user.displayAvatarURL({ size: 2048 });
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle(`${user.username} · Avatar`).setImage(url).setFooter({ text: 'Pluto ✦' })] });
  },
};