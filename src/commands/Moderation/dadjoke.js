import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
export default {
  data: new SlashCommandBuilder().setName('dadjoke').setDescription('Get a random dad joke'),
  category: 'Moderation',
  async execute(interaction) {
    await interaction.deferReply();
    const response = await fetch('https://icanhazdadjoke.com/', { headers: { Accept: 'application/json', 'User-Agent': 'Pluto Discord Bot' }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('The dad-joke service is unavailable right now.');
    const data = await response.json();
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xA78BFA).setTitle('A Pluto Dad Joke').setDescription(data.joke || 'I would tell you a joke about UDP, but you might not get it.').setFooter({ text: 'Pluto ✦' })] });
  },
};