import { SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export default {
  data: new SlashCommandBuilder()
    .setName('membercount')
    .setDescription('Show how many members are in this server'),

  async execute(interaction) {
    const deferSuccess = await InteractionHelper.safeDefer(interaction);
    if (!deferSuccess) {
      logger.warn('MemberCount interaction defer failed', {
        userId: interaction.user.id,
        guildId: interaction.guildId,
        commandName: 'membercount',
      });
      return;
    }

    const guild = interaction.guild;
    if (!guild) {
      await InteractionHelper.safeEditReply(interaction, {
        content: 'This command can only be used inside a server.',
      });
      return;
    }

    const memberCount = guild.memberCount;
    const embed = createEmbed({
      title: `${guild.name} Member Count`,
      description: `This server currently has **${memberCount.toLocaleString('en-US')} members**.`,
    }).setThumbnail(guild.iconURL({ size: 256 }));

    await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });

    logger.info('MemberCount command executed', {
      userId: interaction.user.id,
      guildId: guild.id,
      guildName: guild.name,
      memberCount,
    });
  },
};
