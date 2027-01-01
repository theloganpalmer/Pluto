import { SlashCommandBuilder, ChannelType, MessageFlags, PermissionsBitField } from 'discord.js';

const keyFor = guildId => 'guild:' + guildId + ':timed_messages';
const canManage = interaction => Boolean(interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild) || interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageMessages));
const makeId = () => 'tm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);

export default {
  data: new SlashCommandBuilder().setName('timedmessage').setDescription('Schedule recurring messages in a channel')
    .addSubcommand(s => s.setName('create').setDescription('Create a recurring message')
      .addChannelOption(o => o.setName('channel').setDescription('Where Pluto should post').addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addStringOption(o => o.setName('message').setDescription('Message content').setMaxLength(1800).setRequired(true))
      .addIntegerOption(o => o.setName('interval').setDescription('Minutes between posts').setMinValue(1).setMaxValue(10080).setRequired(true)))
    .addSubcommand(s => s.setName('list').setDescription('List scheduled messages'))
    .addSubcommand(s => s.setName('pause').setDescription('Pause a scheduled message').addStringOption(o => o.setName('id').setDescription('Timed message ID').setRequired(true)))
    .addSubcommand(s => s.setName('resume').setDescription('Resume a scheduled message').addStringOption(o => o.setName('id').setDescription('Timed message ID').setRequired(true)))
    .addSubcommand(s => s.setName('delete').setDescription('Delete a scheduled message').addStringOption(o => o.setName('id').setDescription('Timed message ID').setRequired(true))),
  category: 'Moderation',
  async execute(interaction, _config, client) {
    if (!canManage(interaction)) return interaction.reply({ content: 'You need Manage Server or Manage Messages to manage timed messages.', flags: MessageFlags.Ephemeral });
    const guildId = interaction.guildId;
    const records = (await client.db.get(keyFor(guildId), [])) || [];
    const action = interaction.options.getSubcommand();
    if (action === 'create') {
      const channel = interaction.options.getChannel('channel');
      const content = String(interaction.options.getString('message', true)).trim();
      const interval = interaction.options.getInteger('interval', true);
      if (!channel?.isTextBased?.() || !content || interval < 1 || interval > 10080) return interaction.reply({ content: 'Check the channel, message and interval.', flags: MessageFlags.Ephemeral });
      if (records.filter(item => item.enabled !== false).length >= 25) return interaction.reply({ content: 'This server already has 25 active timed messages. Pause or delete one before adding another.', flags: MessageFlags.Ephemeral });
      const record = { id: makeId(), channelId: channel.id, content, intervalMinutes: interval, enabled: true, createdBy: interaction.user.id, createdAt: Date.now(), nextRunAt: Date.now() + interval * 60000, lastSentAt: null };
      records.push(record);
      await client.db.set(keyFor(guildId), records);
      return interaction.reply({ content: 'Timed message created. ID: ' + record.id + '. It will first post in ' + interval + ' minute(s).', flags: MessageFlags.Ephemeral });
    }
    if (action === 'list') {
      if (!records.length) return interaction.reply({ content: 'There are no timed messages configured for this server.', flags: MessageFlags.Ephemeral });
      const lines = records.map(item => item.id + ' · <#' + item.channelId + '> · every ' + item.intervalMinutes + ' min · ' + (item.enabled === false ? 'Paused' : 'Active'));
      return interaction.reply({ content: '**Scheduled messages**\n' + lines.join('\n'), flags: MessageFlags.Ephemeral });
    }
    const id = interaction.options.getString('id', true);
    const index = records.findIndex(item => item.id === id);
    if (index < 0) return interaction.reply({ content: 'I could not find a timed message with that ID.', flags: MessageFlags.Ephemeral });
    if (action === 'delete') {
      records.splice(index, 1);
      await client.db.set(keyFor(guildId), records);
      return interaction.reply({ content: 'Timed message deleted.', flags: MessageFlags.Ephemeral });
    }
    records[index].enabled = action === 'resume';
    if (action === 'resume') records[index].nextRunAt = Date.now() + records[index].intervalMinutes * 60000;
    await client.db.set(keyFor(guildId), records);
    return interaction.reply({ content: action === 'resume' ? 'Timed message resumed.' : 'Timed message paused.', flags: MessageFlags.Ephemeral });
  }
};
