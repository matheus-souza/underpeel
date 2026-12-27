import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { compareCut } from './cut.ts';

const file = 'samples/simple-design-system.fig';
assert.ok(existsSync(file), 'run `npm run samples` first');

compareCut({
  file,
  inner: 4,
  nodes: [
    '175:4454', '4317:10912', '321:9970', '315:30280', '128:10422', '593:8216',
    '48:11064', '56:15608', '78:25151', '171:24095', '189:28080', '197:23153', '226:13831', '319:33062', '348:13221',
    '515:5459', '562:13999', '598:15007', '2287:22651', '7753:4779', '175:6523', '197:28233',
  ],
});
