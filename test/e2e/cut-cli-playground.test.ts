import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { compareCli } from './cut-cli.ts';

const file = 'samples/auto-layout-playground.fig';
assert.ok(existsSync(file), 'run `npm run samples` first');

compareCli({ file, node: '2411:10339', screens: ['2411:10592', '2411:10735', '2474:1917'] });
