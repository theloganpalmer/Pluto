import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('clean').setDescription('Delete Pluto messages from the selected recent time window')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(o => o.setName('minutes').setDescription('Delete Pluto messages from the last number of minutes').setMinValue(1).setMaxValue(10080).setRequired(true)),
  category: 'Moderation',
  async execute(interaction) {
    const channel = interaction.channel, me = interaction.guild.members.me;
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return interaction.reply({ content: 'You need Manage Messages.', flags: MessageFlags.Ephemeral });
    if (!me?.permissionsIn(channel).has(PermissionFlagsBits.ManageMessages)) return interaction.reply({ content: 'Pluto needs Manage Messages in this channel.', flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const cutoff = Date.now() - interaction.options.getInteger('minutes', true) * 60000;
    let before, scanned = 0, deleted = 0;
    while (scanned < 1000) {
      const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
      if (!batch.size) break;
      scanned += batch.size;
      before = batch.last().id;
      const own = batch.filter(m => m.author.id === interaction.client.user.id && m.createdTimestamp >= cutoff);
      for (const msg of own.values()) {
        try { await msg.delete(); deleted++; } catch {}
      }
      if (batch.size < 100 || batch.last().createdTimestamp < cutoff) break;
    }
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('Cleanup Complete').setDescription(`Deleted **${deleted}** of Pluto's messages from the last **${interaction.options.getInteger('minutes')} minutes**. No other users' messages were touched.`).setFooter({ text: 'Pluto ✦' })] });
  },
};