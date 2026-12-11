import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { configureTicketSystem } from '../../services/ticketService.js';

export default {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Configure Pluto support tickets')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand => subcommand
      .setName('setup')
      .setDescription('Post and configure the private ticket panel')
      .addChannelOption(option => option.setName('panel').setDescription('Channel where members open tickets').addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addRoleOption(option => option.setName('staff_role').setDescription('Role that can view and manage tickets').setRequired(true))
      .addChannelOption(option => option.setName('logs').setDescription('Private channel for ticket transcripts and logs').addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addChannelOption(option => option.setName('category').setDescription('Optional category where ticket channels are created').addChannelTypes(ChannelType.GuildCategory).setRequired(false))),
  category: 'Moderation',
  supportServerOnly: true,

  async execute(interaction, _config, client) {
    if (!interaction.guild || interaction.guild.id !== client.supportGuildId) {
      return interaction.reply({ content: 'This command is only available in Pluto’s official support server.', flags: MessageFlags.Ephemeral });
    }
    const deferred = await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => false);
    if (!deferred) return;
    try {
      const panel = interaction.options.getChannel('panel', true);
      const staffRole = interaction.options.getRole('staff_role', true);
      const logs = interaction.options.getChannel('logs', true);
      const category = interaction.options.getChannel('category');
      const message = await configureTicketSystem(client, interaction.guild, {
        panelChannel: panel,
        staffRole,
        logChannel: logs,
        categoryChannel: category,
      });
      return interaction.editReply({
        content: `💜 Ticket system configured! The ticket panel is now posted in <#${panel.id}>.\nStaff role: <@&${staffRole.id}>\nTranscript and log channel: <#${logs.id}>${category ? `\nTicket category: <#${category.id}>` : ''}\nPanel message: ${message.url}`,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      return interaction.editReply({ content: `Ticket setup failed: ${error.message}` });
    }
  },
};
