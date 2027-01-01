export async function runTimedMessages(client) {
  const now = Date.now();
  for (const [guildId, guild] of client.guilds.cache) {
    try {
      const key = 'guild:' + guildId + ':timed_messages';
      const records = (await client.db.get(key, [])) || [];
      let changed = false;
      for (const record of records) {
        if (record.enabled === false || !Number.isFinite(Number(record.nextRunAt)) || Number(record.nextRunAt) > now) continue;
        const interval = Math.max(1, Math.min(10080, Number(record.intervalMinutes) || 60));
        const channel = await guild.channels.fetch(record.channelId).catch(() => null);
        if (!channel?.isTextBased?.() || typeof channel.send !== 'function') {
          record.enabled = false;
          record.lastError = 'The configured channel is unavailable.';
          changed = true;
          continue;
        }
        try {
          await channel.send({ content: String(record.content || '').slice(0, 1800), allowedMentions: { parse: [], users: [], roles: [], repliedUser: false } });
          record.lastSentAt = now;
          record.nextRunAt = now + interval * 60000;
          delete record.lastError;
        } catch (error) {
          record.lastError = String(error.message || 'Message could not be sent.').slice(0, 200);
          record.nextRunAt = now + 5 * 60000;
        }
        changed = true;
      }
      if (changed) await client.db.set(key, records);
    } catch (error) {
      console.warn('[Timed Messages] Could not process guild ' + guildId + ':', error.message);
    }
  }
}
