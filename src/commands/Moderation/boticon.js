import { Routes, SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export default {
  data: new SlashCommandBuilder()
    .setName('boticon')
    .setDescription("Change Pluto's server-specific profile picture")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand => subcommand
      .setName('set')
      .setDescription("Set Pluto's profile picture in this server")
      .addAttachmentOption(option => option
        .setName('image')
        .setDescription('PNG, JPG, GIF, or WEBP image for Pluto')
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('reset')
      .setDescription("Restore Pluto's default profile picture in this server")),
  category: 'Moderation',
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      return interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'You need Manage Server to customize Pluto.', flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      let avatar = null;
      if (interaction.options.getSubcommand() === 'set') {
        const attachment = interaction.options.getAttachment('image', true);
        const contentType = (attachment.contentType || '').split(';')[0].trim().toLowerCase();
        if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
          return interaction.editReply('Please upload a PNG, JPG, GIF, or WEBP image.');
        }
        if (attachment.size > MAX_IMAGE_BYTES) {
          return interaction.editReply('That image is too large. Please use an image under 8 MB.');
        }

        const response = await fetch(attachment.url, { signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error('Discord could not retrieve the uploaded image.');
        const imageBuffer = Buffer.from(await response.arrayBuffer());
        if (!imageBuffer.length || imageBuffer.length > MAX_IMAGE_BYTES) {
          return interaction.editReply('That image is empty or exceeds the 8 MB limit.');
        }
        avatar = `data:${contentType};base64,${imageBuffer.toString('base64')}`;
      }

      await interaction.client.rest.patch(Routes.guildMember(interaction.guildId), {
        body: { avatar },
        reason: `Server-specific Pluto profile picture changed by ${interaction.user.tag}`,
      });

      const isReset = avatar === null;
      return interaction.editReply({
        embeds: [new EmbedBuilder()
          .setColor(0xA78BFA)
          .setTitle(isReset ? 'Pluto Profile Picture Reset' : 'Pluto Profile Picture Updated')
          .setDescription(isReset
            ? "Pluto's profile picture in this server has been restored to its default."
            : "Pluto's server-specific profile picture has been updated.")
          .setFooter({ text: 'Pluto ✦' })],
      });
    } catch (error) {
      return interaction.editReply(`Discord could not update Pluto's server-specific profile picture: ${error.message || 'Unknown error'}`);
    }
  },
};
