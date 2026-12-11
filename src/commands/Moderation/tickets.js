import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { successEmbed, infoEmbed } from '../../utils/embeds.js';

const CONFIG_KEY = (guildId) => `pluto:public_support:config:${guildId}`;

export default {
  data: new SlashCommandBuilder()
    .setName('tickets')
    .setDescription('Configure this server’s private support ticket workflow.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(sub => sub
      .setName('setup')
      .setDescription('Set up private support tickets for this server.')
      .addChannelOption(option => option.setName('forum').setDescription('Staff-only forum where ticket threads are created.').addChannelTypes(ChannelType.GuildForum).setRequired(true))
      .addChannelOption(option => option.setName('panel').setDescription('Text channel where members open tickets.').addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addRoleOption(option => option.setName('staff_role').setDescription('Role that handles support tickets.').setRequired(true))
      .addChannelOption(option => option.setName('transcripts').setDescription('Staff-only channel where closed ticket transcripts are saved.').addChannelTypes(ChannelType.GuildText).setRequired(true))
    )
    .addSubcommand(sub => sub
      .setName('info')
      .setDescription('View this server’s support ticket configuration.')
    ),
  category: 'Moderation',
  async execute(interaction, _guildConfig, client) {
    const subcommand = interaction.options.getSubcommand();
    const key = CONFIG_KEY(interaction.guildId);
    const config = await client.db.get(key, null);

    if (subcommand === 'info') {
      if (!config) {
        return interaction.reply({ content: 'Support tickets are not configured. Run `/support setup` to get started.', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [infoEmbed('Support Tickets', `**Ticket forum:** <#${config.forumChannelId}>\n**Opening panel:** <#${config.panelChannelId}>\n**Staff role:** <@&${config.staffRoleId}>\n**Transcripts:** <#${config.transcriptChannelId}>\n\nMembers communicate privately with Pluto through DMs. Staff handle tickets in the configured forum.`)],
        flags: MessageFlags.Ephemeral
      });
    }

    const forum = interaction.options.getChannel('forum');
    const panel = interaction.options.getChannel('panel');
    const staffRole = interaction.options.getRole('staff_role');
    const transcripts = interaction.options.getChannel('transcripts');

    if ([forum, panel, transcripts].some(channel => channel.guildId !== interaction.guildId) || staffRole.guild.id !== interaction.guildId) {
      return interaction.reply({ content: 'All selected channels and the staff role must belong to this server.', flags: MessageFlags.Ephemeral });
    }
    const botMember = interaction.guild.members.me;
    const everyoneCanViewForum = forum.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel);
    const everyoneCanViewTranscripts = transcripts.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel);
    if (everyoneCanViewForum || everyoneCanViewTranscripts) {
      return interaction.reply({ content: 'For ticket privacy, the forum and transcript channel must be hidden from @everyone. Give the configured staff role access to both channels, then run /support setup again.', flags: MessageFlags.Ephemeral });
    }
    if (!forum.permissionsFor(staffRole)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads]) ||
        !transcripts.permissionsFor(staffRole)?.has(PermissionFlagsBits.ViewChannel) ||
        !forum.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.ManageThreads]) ||
        !panel.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]) ||
        !transcripts.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles])) {
      return interaction.reply({ content: 'Pluto or the staff role is missing permissions in one or more selected channels. Check View Channel, Send Messages, Send Messages in Threads, and Attach Files for the transcript channel.', flags: MessageFlags.Ephemeral });
    }

    const nextConfig = {
      guildId: interaction.guildId,
      forumChannelId: forum.id,
      panelChannelId: panel.id,
      staffRoleId: staffRole.id,
      transcriptChannelId: transcripts.id,
      updatedAt: Date.now()
    };

    const panelMessage = await panel.send({
      embeds: [infoEmbed('Need a hand?', 'Press the button below to open a private support ticket. Pluto will connect you with this server’s staff team through direct messages.')],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('public_support_open').setLabel('Open a support ticket').setEmoji('📩').setStyle(ButtonStyle.Primary)
      )]
    });

    nextConfig.panelMessageId = panelMessage.id;
    await client.db.set(key, nextConfig);
    return interaction.reply({
      embeds: [successEmbed('Support tickets are ready', `The ticket panel is live in <#${panel.id}>. Tickets will be created in <#${forum.id}>, staff will be notified through <@&${staffRole.id}>, and transcripts will be saved in <#${transcripts.id}>.\n\n**Privacy:** The forum should be visible only to staff. Ticket owners communicate with staff privately through Pluto’s DMs.`)],
      flags: MessageFlags.Ephemeral
    });
  }
};
