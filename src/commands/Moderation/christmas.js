import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';

const timers = new Map();
const SEARCH_API = 'https://commons.wikimedia.org/w/api.php';

async function fetchChristmasImage() {
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: 'filetype:bitmap Christmas aesthetic cozy winter',
    gsrnamespace: '6',
    gsrlimit: '30',
    prop: 'imageinfo',
    iiprop: 'url|mime',
    iiurlwidth: '1200',
    format: 'json',
    origin: '*',
  });
  const response = await fetch(`${SEARCH_API}?${params}`, {
    headers: { 'User-Agent': 'PlutoDiscordBot/1.0 (Christmas image feature)' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Wikimedia image search returned HTTP ${response.status}`);
  const payload = await response.json();
  const pages = Object.values(payload.query?.pages || {}).filter(page =>
    page.imageinfo?.[0]?.mime?.startsWith('image/')
    && page.imageinfo[0].thumburl
  );
  if (!pages.length) throw new Error('No Christmas images were returned by the image provider.');
  const selected = pages[Math.floor(Math.random() * pages.length)];
  return { url: selected.imageinfo[0].thumburl, title: selected.title.replace(/^File:/, '') };
}

async function makeEmbed() {
  const image = await fetchChristmasImage();
  return new EmbedBuilder()
    .setColor(0xA78BFA)
    .setTitle('❄️ Christmas Aesthetic')
    .setDescription('A fresh festive image, refreshed every 10 seconds.')
    .setImage(image.url)
    .setFooter({ text: 'Pluto ✦ · Refreshes every 10 seconds' });
}

export default {
  data: new SlashCommandBuilder()
    .setName('christmas')
    .setDescription('Show rotating aesthetic Christmas images')
    .setDMPermission(false),
  category: 'Moderation',
  async execute(interaction) {
    await interaction.deferReply();
    let embed;
    try {
      embed = await makeEmbed();
    } catch (error) {
      return interaction.editReply({ content: 'Pluto could not retrieve a Christmas image right now. Please try again in a moment.' });
    }
    await interaction.editReply({ embeds: [embed] });
    const message = await interaction.fetchReply();
    const key = `${interaction.guildId || 'dm'}:${interaction.user.id}:christmas`;
    if (timers.has(key)) clearInterval(timers.get(key));
    const timer = setInterval(async () => {
      try {
        await message.edit({ embeds: [await makeEmbed()] });
      } catch {
        clearInterval(timer);
        timers.delete(key);
      }
    }, 10000);
    timer.unref?.();
    timers.set(key, timer);
  },
};
