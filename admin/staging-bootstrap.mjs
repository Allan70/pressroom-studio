import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const origin = 'https://pressroom-stage-admin.torviantech.com';

// The restricted deploy token cannot list account queues. Upload code first,
// then wire the existing synthetic queue separately. Never use this after
// the staging producer is connected: a fresh upload could remove that binding.
export function bootstrapConfig(source, target) {
  const config = structuredClone(source);
  const admin = target === 'admin';
  if (!['admin', 'commerce'].includes(target) ||
      config.name !== 'pressroom-stage-' + target ||
      config.workers_dev !== false || config.preview_urls !== false ||
      ['route', 'routes', 'triggers', 'env'].some(key => key in config)) {
    throw new Error('Expected a closed Pressroom staging Worker.');
  }
  if (admin) {
    if (config.vars?.ADMIN_ORIGIN !== origin ||
        config.vars?.ADMIN_WRITES_ENABLED !== 'false' ||
        config.services?.length !== 1 ||
        config.services[0].binding !== 'PRESSROOM_COMMERCE_API' ||
        config.services[0].service !== 'pressroom-stage-commerce' ||
        'environment' in config.services[0]) {
      throw new Error('Expected staging-only read-only admin.');
    }
  } else {
    if (config.vars?.PUBLIC_URL !== origin || 'services' in config ||
        config.vars?.PAYMENTS_ENABLED !== 'false' ||
        config.vars?.MARKETPLACE_ENABLED !== 'false') {
      throw new Error('Expected staging commerce without payments.');
    }
    config.vars.PRINT_EVENTS_ENABLED = 'false';
  }
  delete config.queues;
  return config;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [directory, target] of [['../server/', 'commerce'], ['./', 'admin']]) {
    const source = new URL(directory + 'wrangler.stage.jsonc', import.meta.url);
    const output = new URL(directory + 'wrangler.stage.bootstrap.json', import.meta.url);
    await writeFile(output, JSON.stringify(bootstrapConfig(JSON.parse(await readFile(source, 'utf8')), target), null, 2) + '\n', {flag: 'wx'});
  }
}
