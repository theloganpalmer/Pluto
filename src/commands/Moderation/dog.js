import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
const timers = new Map();
async function makeEmbed() {
  const response = await fetch('https://dog.ceo/api/breeds/image/random', { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('The dog image service is unavailable right now.');
  const data = await response.json();
  return new EmbedBuilder().setColor(0xA78BFA).setTitle('🐶 Pluto Dog Gallery').setDescription('A new dog photo every 10 seconds.').setImage(data.message).setFooter({ text: 'Pluto ✦ · Refreshes every 10 seconds' });
}
export default {
  data: new SlashCommandBuilder().setName('dog').setDescription('Show rotating dog photos'),
  category: 'Moderation',
  async execute(interaction) {
    await interaction.deferReply();
    await interaction.editReply({ embeds: [await makeEmbed()] });
    const message = await interaction.fetchReply();
    const key = `${interaction.guildId || 'dm'}:${interaction.user.id}:dog`;
    if (timers.has(key)) clearInterval(timers.get(key));
    const timer = setInterval(async () => {
      try { await message.edit({ embeds: [await makeEmbed()] }); }
      catch { clearInterval(timer); timers.delete(key); }
    }, 10000);
    timer.unref?.();
    timers.set(key, timer);
  },
};