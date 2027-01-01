import { readdir } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Pluto is a moderation bot. Events are opt-in: anything not listed here
// stays completely unloaded, even if its source file still exists.
const ENABLED_EVENT_FILES = new Set([
    'guildAuditLogProtection.js',
    'guildMemberAddProtection.js',
    'messageProtection.js',
    'interactionCreate.js',
    'joinRoleAssign.js',
    'messageCreate.js',
    'ready.js',
    'guildCreate.js',
    'channelCreate.js',
    'guildMemberUpdate.js',
    'messageDelete.js',
    'messageUpdate.js',
    'messageReactionAdd.js',
    'messageReactionRemove.js',
    'roleCreate.js',
    'roleDelete.js',
]);

export default async function loadEvents(client) {
    const eventsPath = join(__dirname, '../../events');
    const discoveredFiles = await readdir(eventsPath);
    const eventFiles = discoveredFiles.filter(
        (file) => file.endsWith('.js') && ENABLED_EVENT_FILES.has(file)
    );
    const disabledFiles = discoveredFiles.filter(
        (file) => file.endsWith('.js') && !ENABLED_EVENT_FILES.has(file)
    );

    logger.info(`Found ${eventFiles.length} enabled moderation/audit event files; skipped ${disabledFiles.length} disabled legacy event files`);

    for (const file of eventFiles) {
        const filePath = join(eventsPath, file);
        try {
            const { default: event } = await import(`file://${filePath}`);

            if (!event?.name || typeof event.execute !== 'function') {
                logger.warn(`Event ${file} is missing required "name" or "execute" properties.`);
                continue;
            }

            const safeExecute = async (...args) => {
                try {
                    await event.execute(...args, client);
                } catch (error) {
                    logger.error(`Error executing event ${event.name}:`, error);
                }
            };

            if (event.once) {
                client.once(event.name, safeExecute);
                logger.info(`✅ Registered event: ${event.name}`);
            } else {
                client.on(event.name, safeExecute);
                logger.info(`✅ Registered event: ${event.name}`);
            }
        } catch (error) {
            logger.error(`Error loading event ${file}:`, error);
        }
    }
}
