import { SlashCommandBuilder } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

const ANSWERS = [
  'It is certain.',
  'Without a doubt.',
  'You can count on it.',
  'Yes, definitely.',
  'The signs point to yes.',
  'Most likely.',
  'Outlook good.',
  'Yes.',
  'Absolutely.',
  'It is looking promising.',
  'Reply hazy, try again.',
  'Ask again a little later.',
  'I cannot predict that yet.',
  'The answer is unclear.',
  'Concentrate and ask again.',
  'Do not count on it.',
  'My sources say no.',
  'The outlook is not so good.',
  'Very doubtful.',
  'No.',
];

export default {
  data: new SlashCommandBuilder()
    .setName('ask')
    .setDescription('Ask Pluto a question and receive a magic 8-ball answer.')
    .addStringOption((option) =>
      option
        .setName('question')
        .setDescription('What would you like to ask?')
        .setRequired(true)
        .setMaxLength(200),
    ),
  category: 'Fun',

  async execute(interaction) {
    const question = interaction.options.getString('question', true);
    const answer = ANSWERS[Math.floor(Math.random() * ANSWERS.length)];
    const safeQuestion = question.replace(/@/g, '@\u200b');

    const embed = successEmbed(
      '🔮 Pluto’s Magic 8-Ball',
      `**Your question**\n${safeQuestion}\n\n**The 8-Ball says**\n✨ ${answer}`,
    );

    await InteractionHelper.safeReply(interaction, { embeds: [embed] });
    logger.debug(`Ask command executed by user ${interaction.user.id} in guild ${interaction.guildId}`);
  },
};
