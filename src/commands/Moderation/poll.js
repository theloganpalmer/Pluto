import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
const EMOJIS = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];
const keyFor = id => `guild:${id}:pluto_polls`;
const getOptions = (interaction) => [1,2,3,4,5].map(i => interaction.options.getString(`option${i}`)).filter(Boolean);
const build = (question, options) => new EmbedBuilder().setColor(0xA78BFA).setTitle('📊 '+question).setDescription(options.map((v,i)=>`${EMOJIS[i]} ${v}`).join('\n')+'\n\nReact below to vote.').setFooter({ text: 'Pluto ✦' });
export default {
  data: new SlashCommandBuilder().setName('poll').setDescription('Create, edit, or delete a poll')
    .addSubcommand(s => s.setName('create').setDescription('Create a poll')
      .addStringOption(o=>o.setName('question').setDescription('Poll question').setMaxLength(250).setRequired(true))
      .addStringOption(o=>o.setName('option1').setDescription('First option').setMaxLength(100).setRequired(true))
      .addStringOption(o=>o.setName('option2').setDescription('Second option').setMaxLength(100).setRequired(true))
      .addStringOption(o=>o.setName('option3').setDescription('Third option').setMaxLength(100))
      .addStringOption(o=>o.setName('option4').setDescription('Fourth option').setMaxLength(100))
      .addStringOption(o=>o.setName('option5').setDescription('Fifth option').setMaxLength(100)))
    .addSubcommand(s => s.setName('edit').setDescription('Edit a poll you created')
      .addStringOption(o=>o.setName('message_id').setDescription('Poll message ID').setRequired(true))
      .addStringOption(o=>o.setName('question').setDescription('Updated question').setMaxLength(250).setRequired(true))
      .addStringOption(o=>o.setName('option1').setDescription('First option').setMaxLength(100).setRequired(true))
      .addStringOption(o=>o.setName('option2').setDescription('Second option').setMaxLength(100).setRequired(true))
      .addStringOption(o=>o.setName('option3').setDescription('Third option').setMaxLength(100))
      .addStringOption(o=>o.setName('option4').setDescription('Fourth option').setMaxLength(100))
      .addStringOption(o=>o.setName('option5').setDescription('Fifth option').setMaxLength(100)))
    .addSubcommand(s => s.setName('delete').setDescription('Delete a poll you created').addStringOption(o=>o.setName('message_id').setDescription('Poll message ID').setRequired(true))),
  category: 'Moderation',
  async execute(interaction, _config, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guildId = interaction.guildId, action = interaction.options.getSubcommand();
    const polls = (await client.db.get(keyFor(guildId), {})) || {};
    if (action === 'create') {
      const question = interaction.options.getString('question', true), options = getOptions(interaction);
      if (options.length < 2) return interaction.editReply({ content: 'A poll needs at least two options.', flags: MessageFlags.Ephemeral });
      const message = await interaction.channel.send({ embeds: [build(question, options)] });
      for (let i=0;i<options.length;i++) await message.react(EMOJIS[i]);
      polls[message.id] = { channelId: message.channelId, question, options, creatorId: interaction.user.id, createdAt: Date.now() };
      await client.db.set(keyFor(guildId), polls);
      return interaction.editReply({ content: `Poll created: ${message.url}`, flags: MessageFlags.Ephemeral });
    }
    const messageId = interaction.options.getString('message_id', true), record = polls[messageId];
    if (!record) return interaction.editReply({ content: 'I could not find that poll in this server.', flags: MessageFlags.Ephemeral });
    if (record.creatorId !== interaction.user.id && !interaction.memberPermissions?.has('ManageMessages')) return interaction.editReply({ content: 'Only the poll creator or a moderator with Manage Messages can change this poll.', flags: MessageFlags.Ephemeral });
    const channel = await interaction.guild.channels.fetch(record.channelId).catch(()=>null);
    const message = channel ? await channel.messages.fetch(messageId).catch(()=>null) : null;
    if (action === 'delete') {
      if (message) await message.delete();
      delete polls[messageId]; await client.db.set(keyFor(guildId), polls);
      return interaction.editReply({ content: 'Poll deleted.', flags: MessageFlags.Ephemeral });
    }
    if (!message) return interaction.editReply({ content: 'The poll message no longer exists. Use /poll delete to clear its saved record.', flags: MessageFlags.Ephemeral });
    const question = interaction.options.getString('question', true), options = getOptions(interaction);
    if (options.length < 2) return interaction.editReply({ content: 'A poll needs at least two options.', flags: MessageFlags.Ephemeral });
    await message.edit({ embeds: [build(question, options)] });
    await message.reactions.removeAll();
    for (let i=0;i<options.length;i++) await message.react(EMOJIS[i]);
    polls[messageId] = { ...record, question, options, updatedAt: Date.now() };
    await client.db.set(keyFor(guildId), polls);
    return interaction.editReply({ content: 'Poll updated.', flags: MessageFlags.Ephemeral });
  },
};