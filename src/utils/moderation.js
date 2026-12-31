// moderation.js

import { logEvent as logAuditEvent, EVENT_TYPES } from '../services/loggingService.js';
import { formatLogLine } from './logging/logEmbeds.js';
import { logger } from './logger.js';
import { getFromDb, setInDb } from './database.js';

const caseIdQueues = new Map();
const caseActionQueues = new Map();

const ACTION_TO_EVENT_TYPE = {
  'Member Banned': EVENT_TYPES.MODERATION_BAN,
  'Member Softbanned': EVENT_TYPES.MODERATION_BAN,
  'Member Kicked': EVENT_TYPES.MODERATION_KICK,
  'Member Timed Out': EVENT_TYPES.MODERATION_TIMEOUT,
  'Member Untimeouted': EVENT_TYPES.MODERATION_UNTIMEOUT,
  'Member Unbanned': EVENT_TYPES.MODERATION_UNBAN,
  'User Warned': EVENT_TYPES.MODERATION_WARN,
  'Warning Deleted': EVENT_TYPES.MODERATION_WARN,
  'Warnings Cleared': EVENT_TYPES.MODERATION_WARN,
  'Channel Slowmode Updated': EVENT_TYPES.MODERATION_CONFIG,
  'Warnings Viewed': EVENT_TYPES.MODERATION_WARN,
  'Messages Purged': EVENT_TYPES.MODERATION_PURGE,
  'Channel Locked': EVENT_TYPES.MODERATION_LOCK,
  'Channel Unlocked': EVENT_TYPES.MODERATION_UNLOCK,
  'DM Sent': EVENT_TYPES.MODERATION_DM,
  'Bot Message Sent': EVENT_TYPES.MODERATION_CONFIG,
  'Log Channel Activated': EVENT_TYPES.MODERATION_CONFIG,
  'Log Filter Updated': EVENT_TYPES.MODERATION_CONFIG,
  'Case Created': EVENT_TYPES.MODERATION_CONFIG,
  'Case Updated': EVENT_TYPES.MODERATION_CONFIG,
  'Case Reason Updated': EVENT_TYPES.MODERATION_CONFIG,
  'Moderator Note Added': EVENT_TYPES.MODERATION_CONFIG,
  'Moderator Note Removed': EVENT_TYPES.MODERATION_CONFIG,
  'Moderator Notes Cleared': EVENT_TYPES.MODERATION_CONFIG,
};

function buildModerationLogData(event) {
  const targetIdMatch = event.target?.match(/\((\d+)\)/);
  const targetId = targetIdMatch?.[1];
  const executorIdMatch = event.executor?.match(/\((\d+)\)/);
  const executorTag = event.executor?.split(' (')[0] || 'Moderator';

  const lines = [];
  if (event.action === 'DM Sent') {
    if (event.executor) {
      lines.push(formatLogLine('Sent By', event.executor));
    }
    if (event.target) {
      lines.push(formatLogLine('Sent To', event.target));
    }
  } else if (event.target) {
    lines.push(formatLogLine('User', event.target));
  }
  if (event.metadata?.message) {
    lines.push(formatLogLine('Message Sent', event.metadata.message));
  }
  if (event.reason) {
    const reason = event.reason.length > 900
      ? `${event.reason.substring(0, 897)}...`
      : event.reason;
    lines.push(formatLogLine('Reason', reason));
  }
  if (event.duration) {
    lines.push(formatLogLine('Duration', event.duration));
  }
  if (event.caseId) {
    lines.push(formatLogLine('Case', `\`${event.caseId}\``));
  }

  const meta = [];
  if (event.metadata) {
    Object.entries(event.metadata).forEach(([key, value]) => {
      if (value !== undefined && value !== null && key !== 'userId' && key !== 'moderatorId' && key !== 'message') {
        meta.push([key.charAt(0).toUpperCase() + key.slice(1), String(value)]);
      }
    });
  }

  const title = event.caseId ? `${event.action} · Case #${event.caseId}` : event.action;

  return {
    title,
    lines,
    meta,
    userId: event.metadata?.userId || targetId || undefined,
    thumbnail: targetId ? `https://cdn.discordapp.com/embed/avatars/${Number(targetId) % 5}.png` : undefined,
    footer: executorIdMatch
      ? { text: executorTag, iconURL: undefined }
      : undefined,
  };
}

export async function logEvent({ client, guild, guildId, event }) {
  try {
    if (!guild && guildId) {
      guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    }
    if (!guild) {
      logger.warn('logEvent invoked without valid guild or guildId');
      return;
    }

    const eventType = ACTION_TO_EVENT_TYPE[event.action] || EVENT_TYPES.MODERATION_CONFIG;
    const data = buildModerationLogData(event);

    await logAuditEvent({
      client,
      guildId: guild.id,
      eventType,
      data,
    });

    logger.info(`Moderation action logged: ${event.action} by ${event.executor} on ${event.target} in guild ${guild.id}`);
  } catch (error) {
    logger.error('Error logging moderation event:', error);
  }
}

export async function generateCaseId(client, guildId) {
  const caseKey = `moderation_cases_${guildId}`;
  const previous = caseIdQueues.get(guildId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  const queued = previous.then(() => current);
  caseIdQueues.set(guildId, queued);

  await previous;
  try {
    // Serialize ID allocation within this bot process to prevent simultaneous
    // actions from receiving the same case number.
    const currentCase = await getFromDb(caseKey, 0);
    const nextCase = Number(currentCase || 0) + 1;
    const saved = await setInDb(caseKey, nextCase);
    if (!saved) throw new Error('Database rejected the next moderation case number');
    return nextCase;
  } catch (error) {
    logger.error(`Error generating case ID for guild ${guildId}:`, error);
    throw new Error('Could not generate a persistent moderation case ID', { cause: error });
  } finally {
    release();
    if (caseIdQueues.get(guildId) === queued) caseIdQueues.delete(guildId);
  }
}

export async function storeModerationCase({ guildId, caseId, caseData }) {
  try {
    const caseKey = `moderation_case_${guildId}_${caseId}`;
    const caseDataWithTimestamp = {
      ...caseData,
      createdAt: new Date().toISOString(),
      caseId
    };
    
    const caseSaved = await setInDb(caseKey, caseDataWithTimestamp);
    if (!caseSaved) throw new Error('Database rejected moderation case record');
    
    const caseListKey = `moderation_cases_list_${guildId}`;
    const caseList = await getFromDb(caseListKey, []);
    caseList.push(caseDataWithTimestamp);
    
    if (caseList.length > 1000) {
      caseList.splice(0, caseList.length - 1000);
    }
    
    const listSaved = await setInDb(caseListKey, caseList);
    if (!listSaved) throw new Error('Database rejected moderation case index');
    return true;
  } catch (error) {
    logger.error("Error storing moderation case:", error);
    return false;
  }
}

export async function updateModerationCaseReason(guildId, caseId, reason, moderatorId) {
  try {
    const caseKey = `moderation_case_${guildId}_${caseId}`;
    const existing = await getFromDb(caseKey, null);
    if (!existing) return { success: false, message: 'Case not found' };

    const updated = {
      ...existing,
      reason,
      updatedAt: new Date().toISOString(),
      reasonUpdatedBy: moderatorId,
    };
    const caseSaved = await setInDb(caseKey, updated);
    if (!caseSaved) throw new Error('Database rejected updated case record');

    const listKey = `moderation_cases_list_${guildId}`;
    const cases = await getFromDb(listKey, []);
    if (Array.isArray(cases)) {
      const index = cases.findIndex((entry) => Number(entry.caseId) === Number(caseId));
      if (index !== -1) {
        cases[index] = updated;
        const listSaved = await setInDb(listKey, cases);
        if (!listSaved) throw new Error('Database rejected updated case index');
      }
    }

    return { success: true, previousReason: existing.reason || 'No reason provided', case: updated };
  } catch (error) {
    logger.error(`Error updating case #${caseId} in guild ${guildId}:`, error);
    throw error;
  }
}

export async function getModerationCases(guildId, filters = {}) {
  try {
    const { userId, moderatorId, action, limit = 50, offset = 0 } = filters;
    
    const allCases = [];
    
    const caseListKey = `moderation_cases_list_${guildId}`;
    const caseList = await getFromDb(caseListKey, []);
    
    let filteredCases = caseList;
    
    if (userId) {
      filteredCases = filteredCases.filter(case_ => case_.targetUserId === userId);
    }
    
    if (moderatorId) {
      filteredCases = filteredCases.filter(case_ => case_.moderatorId === moderatorId);
    }
    
    if (action) {
      filteredCases = filteredCases.filter(case_ => case_.action === action);
    }
    
    filteredCases.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    return filteredCases.slice(offset, offset + limit);
  } catch (error) {
    logger.error("Error getting moderation cases:", error);
    return [];
  }
}

export async function logModerationAction({ client, guild, event }) {
  const guildId = guild.id;
  const previous = caseActionQueues.get(guildId) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const queued = previous.then(() => gate);
  caseActionQueues.set(guildId, queued);

  await previous;
  try {
    const caseId = await generateCaseId(client, guildId);

    const stored = await storeModerationCase({
      guildId,
      caseId,
      caseData: {
        action: event.action,
        target: event.target,
        executor: event.executor,
        reason: event.reason,
        duration: event.duration,
        metadata: event.metadata,
        targetUserId: event.metadata?.userId,
        moderatorId: event.metadata?.moderatorId,
      },
    });

    if (!stored) {
      throw new Error(`Moderation action succeeded but case #${caseId} could not be saved to the database`);
    }

    await logEvent({
      client,
      guild,
      event: {
        ...event,
        caseId,
      },
    });

    return caseId;
  } finally {
    release();
    if (caseActionQueues.get(guildId) === queued) caseActionQueues.delete(guildId);
  }
}