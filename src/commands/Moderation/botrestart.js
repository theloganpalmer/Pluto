import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { infoEmbed, successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('botrestart')
    .setDescription('Restart Pluto (official support server administrators only)')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  category: 'Moderation',
  supportServerOnly: true,
  prefixOnly: false,
  async execute(interaction, _config, client) {
    const supportGuildId = client.supportGuildId || process.env.SUPPORT_GUILD_ID;
    if (!interaction.guild || !supportGuildId || interaction.guild.id !== supportGuildId) {
      return interaction.reply({ embeds: [infoEmbed('Unavailable', 'This command is only available in the official support server.')], flags: MessageFlags.Ephemeral });
    }
    const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
      || interaction.member?.permissions?.has(PermissionFlagsBits.Administrator);
    if (!isAdmin) {
      return interaction.reply({ embeds: [infoEmbed('Permission Required', 'Only server administrators can restart Pluto from the support server.')], flags: MessageFlags.Ephemeral });
    }
    await interaction.reply({
      embeds: [successEmbed('Restarting Pluto', 'The restart has been requested. Pluto will reconnect automatically in a moment.')],
      flags: MessageFlags.Ephemeral,
    });
    setTimeout(() => {
      logger.warn('Administrator requested an intentional Pluto restart from the support server.');
      try { client.destroy(); } catch {}
      // Railway's restart-on-failure policy starts a fresh bot process.
      process.exit(1);
    }, 1200);
  },
};