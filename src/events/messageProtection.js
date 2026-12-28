import { Events, PermissionFlagsBits } from 'discord.js';
import { getProtectionSettings } from '../services/protectionSettings.js';

const INVITE_PATTERN = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[\w-]+/i;

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    if (!message.guild || message.author.bot || !message.member) return;
    const settings = await getProtectionSettings(client, message.guild.id);
    const isManager = message.member.permissions.has(PermissionFlagsBits.ManageGuild)
      || message.member.permissions.has(PermissionFlagsBits.Administrator)
      || message.guild.ownerId === message.author.id;

    if (settings.antiinvite.enabled && !isManager && INVITE_PATTERN.test(message.content || '')) {
      await message.delete().catch(() => {});
      await message.channel.send({ content: `${message.author}, Discord invite links are not permitted here.` })
        .then((notice) => setTimeout(() => notice.delete().catch(() => {}), 5000)).catch(() => {});
      return;
    }

    if (!settings.antispam.enabled || isManager) return;
    const now = Date.now();
    const key = `pluto:antispam:messages:${message.guild.id}:${message.author.id}`;
    const recent = (await client.db.get(key, [])).filter((item) => now - item.time < settings.antispam.windowMs);
    recent.push({ time: now, content: String(message.content || '').trim().toLowerCase().slice(0, 500) });
    await client.db.set(key, recent);
    const repeated = recent.filter((item) => item.content && item.content === recent[recent.length - 1].content).length >= 3;
    if (recent.length < settings.antispam.threshold && !repeated) return;

    await message.delete().catch(() => {});
    const botMember = message.guild.members.me;
    if (botMember?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      await message.member.timeout(settings.antispam.timeoutMs, 'Pluto anti-spam protection').catch(() => {});
    }
    const notice = await message.channel.send({ content: `${message.author}, your messages were flagged as spam. Please slow down.` }).catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 7000);
    await client.db.set(key, []);
  },
};
