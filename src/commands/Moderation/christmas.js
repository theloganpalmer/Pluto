import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
const timers = new Map();
const makeEmbed = () => new EmbedBuilder().setColor(0xA78BFA).setTitle('❄️ Christmas Aesthetic').setDescription('A fresh festive image, refreshed every 10 seconds.').setImage(`https://loremflickr.com/1200/800/christmas,cozy,aesthetic?lock=${Math.floor(Math.random()*100000000)}`).setFooter({ text: 'Pluto ✦ · Refreshes every 10 seconds' });
export default {
  data: new SlashCommandBuilder().setName('christmas').setDescription('Show rotating aesthetic Christmas images'),
  category: 'Moderation',
  async execute(interaction) {
    await interaction.reply({ embeds: [makeEmbed()] });
    const message = await interaction.fetchReply();
    const key = `${interaction.guildId || 'dm'}:${interaction.user.id}:christmas`;
    if (timers.has(key)) clearInterval(timers.get(key));
    const timer = setInterval(() => message.edit({ embeds: [makeEmbed()] }).catch(() => { clearInterval(timer); timers.delete(key); }), 10000);
    timer.unref?.();
    timers.set(key, timer);
  },
};