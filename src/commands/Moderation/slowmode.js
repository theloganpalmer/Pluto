import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { logEvent } from '../../utils/moderation.js';

export default {
  category: 'Moderation',
  data: new SlashCommandBuilder()
    .setName('slowmode')
    .setDescription('Set or clear slowmode in a text channel.')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addIntegerOption((o) => o.setName('seconds').setDescription('Delay between messages, 0 to disable (max 21600)').setMinValue(0).setMaxValue(21600).setRequired(true))
    .addChannelOption((o) => o.setName('channel').setDescription('Channel to configure, defaults to this channel.')),

  async execute(interaction, _config, client) {
    const channel = interaction.options.getChannel('channel') || interaction.channel;
    const seconds = interaction.options.getInteger('seconds', true);
    if (typeof channel.setRateLimitPerUser !== 'function') {
      return interaction.reply({ embeds: [successEmbed('Unsupported Channel', 'Slowmode can only be set on text-based channels.')], ephemeral: true });
    }
    await channel.setRateLimitPerUser(seconds, `Slowmode changed by ${interaction.user.tag}`);
    await logEvent({
      client,
      guild: interaction.guild,
      event: {
        action: 'Channel Slowmode Updated',
        target: channel.toString(),
        executor: `${interaction.user.tag} (${interaction.user.id})`,
        reason: seconds === 0 ? 'Slowmode disabled' : `Slowmode set to ${seconds} seconds`,
        metadata: { channelId: channel.id, seconds, moderatorId: interaction.user.id },
      },
    });
    return interaction.reply({
      embeds: [successEmbed('Slowmode Updated', seconds === 0 ? `Slowmode disabled in ${channel}.` : `Slowmode set to **${seconds} seconds** in ${channel}.`)],
      ephemeral: true,
    });
  },
};
