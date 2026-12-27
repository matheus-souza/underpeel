import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { compareCli } from './cut-cli.ts';

const file = 'samples/simple-design-system.fig';
assert.ok(existsSync(file), 'run `npm run samples` first');

compareCli({ file, node: '175:4454', screens: ['321:9427', '321:9718', '227:18235'] });
