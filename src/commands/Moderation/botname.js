import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('botname')
    .setDescription("Change Pluto's server-specific nickname")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand => subcommand
      .setName('set')
      .setDescription("Set Pluto's nickname in this server")
      .addStringOption(option => option
        .setName('nickname')
        .setDescription('The nickname Pluto should use in this server')
        .setMinLength(1)
        .setMaxLength(32)
        .setRequired(true)))
    .addSubcommand(subcommand => subcommand
      .setName('reset')
      .setDescription("Restore Pluto's default name in this server")),
  category: 'Moderation',
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      return interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'You need Manage Server to customize Pluto.', flags: MessageFlags.Ephemeral });
    }

    const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
    if (!me?.permissions.has(PermissionFlagsBits.ChangeNickname)) {
      return interaction.reply({ content: 'Pluto needs the Change Nickname permission in this server.', flags: MessageFlags.Ephemeral });
    }

    const isReset = interaction.options.getSubcommand() === 'reset';
    const nickname = isReset ? null : interaction.options.getString('nickname', true).trim();
    if (!isReset && !nickname) {
      return interaction.reply({ content: 'Please provide a nickname containing at least one non-space character.', flags: MessageFlags.Ephemeral });
    }

    try {
      await me.setNickname(nickname, `Server-specific Pluto name changed by ${interaction.user.tag}`);
      const description = isReset
        ? "Pluto's server-specific nickname has been reset to its default."
        : `Pluto will now appear as **${nickname}** in this server.`;
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Pluto Name Updated').setDescription(description).setFooter({ text: 'Pluto ✦' })],
        flags: MessageFlags.Ephemeral,
      });
    } catch (error) {
      return interaction.reply({ content: `Discord could not update Pluto's nickname: ${error.message || 'Unknown error'}`, flags: MessageFlags.Ephemeral });
    }
  },
};
