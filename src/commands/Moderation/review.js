import { SlashCommandBuilder, EmbedBuilder, MessageFlags } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const REVIEW_CHANNEL_ID = '1578136974450106378';
const EMBED_COLOR = 0xA78BFA;

function renderStars(rating) {
  return '⭐'.repeat(rating) + '☆'.repeat(5 - rating);
}

export default {
  data: new SlashCommandBuilder()
    .setName('review')
    .setDescription('Leave a review for Pluto')
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('add')
        .setDescription('Submit a review for Pluto')
        .addIntegerOption((option) =>
          option
            .setName('stars')
            .setDescription('Your rating from 1 to 5 stars')
            .setMinValue(1)
            .setMaxValue(5)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName('description')
            .setDescription('Write your review')
            .setMinLength(5)
            .setMaxLength(1000)
            .setRequired(true),
        ),
    ),
  category: 'Moderation',

  async execute(interaction, _config, client) {
    if (!interaction.inGuild() || !interaction.guild) {
      return InteractionHelper.safeReply(interaction, {
        content: 'You can only submit a review from a server where Pluto is installed.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const deferred = await InteractionHelper.safeDefer(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!deferred) return;

    const stars = interaction.options.getInteger('stars', true);
    const description = interaction.options.getString('description', true).trim();

    if (stars < 1 || stars > 5 || description.length < 5) {
      return InteractionHelper.safeEditReply(interaction, {
        content: 'Please provide a rating from 1 to 5 stars and a review of at least 5 characters.',
      });
    }

    const reviewChannel = await client.channels.fetch(REVIEW_CHANNEL_ID).catch(() => null);
    if (!reviewChannel || !reviewChannel.isTextBased() || !reviewChannel.send) {
      return InteractionHelper.safeEditReply(interaction, {
        content: 'The Pluto review channel is currently unavailable. Please try again later.',
      });
    }

    const submittedAt = new Date();
    const reviewEmbed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle('💜 New Pluto Review')
      .setThumbnail(interaction.guild.iconURL({ size: 256 }) || client.user.displayAvatarURL({ size: 256 }))
      .addFields(
        {
          name: '🏠 Server',
          value: `**${interaction.guild.name}**\\n` + `ID: \`${interaction.guild.id}\``,
          inline: true,
        },
        {
          name: '✍️ Reviewed by',
          value: `${interaction.user}\\n${interaction.user.tag}`,
          inline: true,
        },
        {
          name: '⭐ Rating',
          value: `**${stars}/5** ${renderStars(stars)}`,
          inline: false,
        },
        {
          name: '📝 Review',
          value: description,
          inline: false,
        },
      )
      .setFooter({ text: 'Pluto ✦ Community Reviews' })
      .setTimestamp(submittedAt);

    await reviewChannel.send({
      embeds: [reviewEmbed],
      allowedMentions: { parse: [] },
    });

    return InteractionHelper.safeEditReply(interaction, {
      content: '💜 Thank you! Your review has been submitted successfully.',
    });
  },
};
