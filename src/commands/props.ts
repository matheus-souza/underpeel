import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { readNodeAndNames, readStyleNodes, readVariables } from '../engine.ts';
import { bytes, isOver, MAX_BYTES } from '../limit.ts';
import { countLines, formatProps, props, summary, type Context, type NodeProps, type Props } from '../props.ts';
import { oneLine, quote } from '../text.ts';
import type { DesignNode } from '../node.ts';

const find = (node: DesignNode, id: string): DesignNode | undefined =>
  node.id === id ? node : node.children?.map(c => find(c, id)).find(Boolean);

export const propsCommand: Command = {
  usage: ['props <file.fig> <node> [--expand] [--json]   what to write for a node, apart from the spaces'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { expand: { type: 'boolean' }, json: { type: 'boolean' } },
    });
    const [file, node, extra] = positionals;
    if (!file || !node || extra !== undefined) throw new UsageError('props needs a file and a node');
    const { document, styles, components } = await readNodeAndNames(file, node);
    const context: Context = { styles, components, variables: {} };
    let answer = props(document, context, values.expand);
    // More reads of the file, only when something is not there: the values of a style, then the names of variables.
    const styled = answer.missingStyles.length > 0;
    if (styled) {
      context.styleNodes = await readStyleNodes(file, answer.missingStyles);
      answer = props(document, context, values.expand);
    }
    if (answer.ids.length) {
      // The variables of a style are not among those of the node: then every variable is read.
      Object.assign(context, await readVariables(file, styled ? undefined : node));
      answer = props(document, context, values.expand);
    }
    const render = (at: Props): string => {
      if (!values.json) return formatProps(at, file);
      const { ids: _, missingStyles: __, parts: ___, ...data } = at;
      return JSON.stringify(data);
    };
    const full = render(answer);
    // The entries under the node that was asked: each one can be asked alone.
    const [top] = answer.nodes as [NodeProps];
    if (!isOver(full) || !top.children.length) return full;
    const parts = answer.parts.map(({ id, type, name }) => {
      // Asked alone, the part is the node of the command: its own instance is open.
      const alone = props(find(document, id)!, context, values.expand);
      return { id, type, name, lines: countLines(alone.nodes), bytes: bytes(`${render(alone)}\n`) };
    });
    const reason = `the detail is ${bytes(full)} bytes, over ${MAX_BYTES}`;
    if (values.json) {
      return { full, map: JSON.stringify({ incomplete: { reason }, node: { id: top.id, name: top.name }, parts }) };
    }
    const line = formatProps({ ...answer, nodes: [{ ...top, children: [] }], styles: answer.styles.filter(([label]) => top.attributes.includes(label)), variables: [], components: [] }, file).split('\n').slice(1);
    return { full, map: [
      summary(answer, file),
      `incomplete: ${reason}. Ask one part at a time: props ${oneLine(file)} <id>`,
      ...line,
      ...parts.map(p => `[${p.id}] ${p.type}${p.name === undefined ? '' : ` ${quote(p.name)}`}: ${p.lines} line${p.lines === 1 ? '' : 's'}, ${p.bytes} bytes`),
    ].join('\n') };
  },
};
