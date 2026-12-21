import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const config=JSON.parse(await readFile(new URL('./wrangler.production-check.jsonc',import.meta.url),'utf8'));
assert.equal(config.name,'pressroom-admin');
assert.equal(config.workers_dev,false);
assert.equal(config.preview_urls,false);
assert.equal(config.assets.run_worker_first,true);
assert.deepEqual(config.vars,{
 ADMIN_ORIGIN:'https://pressroomadmin.torvian.work',
 FIREBASE_PROJECT_ID:'',
 ADMIN_WRITES_ENABLED:'false',
});
for(const key of ['routes','route','services','queues','durable_objects','triggers','migrations']) {
 assert.equal(Object.hasOwn(config,key),false,'Closed target cannot set '+key);
}
console.log('Closed admin target has no ingress, provider or commerce binding.');
