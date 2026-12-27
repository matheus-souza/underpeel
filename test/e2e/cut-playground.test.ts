import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { compareCut } from './cut.ts';

const file = 'samples/auto-layout-playground.fig';
assert.ok(existsSync(file), 'run `npm run samples` first');

compareCut({
  file,
  inner: 2,
  nodes: [
    '2411:10339', '2411:10592', '2411:10735', '2411:12236', '2411:12953', '2474:1917',
    '1620:1519', '1620:2292', '1620:3174', '1828:3576', '2411:10235', '2411:10483', '2411:10851', '2411:10974',
    '2411:11847', '2411:11972', '2411:12088', '2411:12448', '2411:12601', '2411:12757', '2412:2240',
  ],
});
