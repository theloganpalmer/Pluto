import { SlashCommandBuilder } from 'discord.js';
export default { data: new SlashCommandBuilder().setName('prefix').setDescription('Manage this server prefix'), category: 'Moderation', async execute(interaction, _config, client) { await interaction.reply('Prefix command setup'); } };
