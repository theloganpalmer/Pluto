const MAX_MEMBER_MESSAGES = 250;
const queues = new Map();

function messageKey(guildId, userId) {
  return 'pluto:intelligence:messages:' + guildId + ':' + userId;
}
function activityKey(guildId, userId) {
  return 'pluto:intelligence:member:' + guildId + ':' + userId;
}
function serializeAttachments(message) {
  return [...(message.attachments?.values?.() || [])].map(item => ({
    name: item.name || 'Attachment',
    url: item.url || null,
    contentType: item.contentType || null
  })).slice(0, 10);
}
async function serial(key, task) {
  const previous = queues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  queues.set(key, current);
  try { return await current; }
  finally { if (queues.get(key) === current) queues.delete(key); }
}

export async function recordMemberMessage(client, message) {
  if (!message?.guildId || !message.author?.id || message.author.bot || !message.id) return;
  const guildId = message.guildId;
  const userId = message.author.id;
  const key = messageKey(guildId, userId);
  const createdAt = message.createdTimestamp || Date.now();
  await serial(key, async () => {
    const rows = await client.db.get(key, []);
    const list = Array.isArray(rows) ? rows : [];
    const entry = {
      id: message.id,
      channelId: message.channelId,
      channelName: message.channel?.name || 'Unknown channel',
      content: String(message.content || '').slice(0, 4000),
      attachments: serializeAttachments(message),
      createdAt,
      editedAt: null,
      deletedAt: null
    };
    const existing = list.findIndex(item => item.id === message.id);
    if (existing >= 0) list[existing] = { ...list[existing], ...entry };
    else list.push(entry);
    await client.db.set(key, list.slice(-MAX_MEMBER_MESSAGES));
  });
  await client.db.set(activityKey(guildId, userId), {
    userId,
    lastMessageAt: new Date(createdAt).toISOString(),
    lastChannelId: message.channelId || null,
    lastChannelName: message.channel?.name || 'Unknown channel'
  });
}

export async function updateMemberMessage(client, message) {
  if (!message?.guildId || !message.author?.id || message.author.bot || !message.id) return;
  const key = messageKey(message.guildId, message.author.id);
  await serial(key, async () => {
    const rows = await client.db.get(key, []);
    if (!Array.isArray(rows)) return;
    const index = rows.findIndex(item => item.id === message.id);
    if (index < 0) return;
    const previous = rows[index];
    rows[index] = {
      ...previous,
      content: String(message.content || '').slice(0, 4000),
      attachments: serializeAttachments(message),
      editedAt: new Date().toISOString()
    };
    await client.db.set(key, rows.slice(-MAX_MEMBER_MESSAGES));
  });
}

export async function markMemberMessageDeleted(client, message) {
  if (!message?.guildId || !message.author?.id || message.author.bot || !message.id) return;
  const key = messageKey(message.guildId, message.author.id);
  await serial(key, async () => {
    const rows = await client.db.get(key, []);
    if (!Array.isArray(rows)) return;
    const index = rows.findIndex(item => item.id === message.id);
    if (index < 0) return;
    rows[index] = { ...rows[index], deletedAt: new Date().toISOString() };
    await client.db.set(key, rows.slice(-MAX_MEMBER_MESSAGES));
  });
}
