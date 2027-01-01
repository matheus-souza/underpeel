import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { brief } from '../contract.ts';
import { readNode, readNodeAndNames, readStyleNodes, readVariables } from '../engine.ts';
import { bytes, isOver, MAX_BYTES } from '../limit.ts';
import { countLines, degreesOf, formatProps, props, summary, type Context, type NodeProps, type Props } from '../props.ts';
import { pathArgument, quote } from '../text.ts';
import { target } from '../target.ts';
import type { DesignNode } from '../node.ts';

const find = (node: DesignNode, id: string): DesignNode | undefined =>
  node.id === id ? node : node.children?.map(c => find(c, id)).find(Boolean);

/** The rotation of what holds `id` inside `node`, in degrees. */
function turnAbove(node: DesignNode, id: string, above = 0): number | undefined {
  if (node.id === id) return above;
  for (const child of node.children ?? []) {
    const found = turnAbove(child, id, above + degreesOf(node.rotation));
    if (found !== undefined) return found;
  }
  return undefined;
}

/** A node inside an instance, asked alone, does not say that the instance is turned: the instance does. */
async function turnOfInstance(file: string, id: string): Promise<number> {
  const instance = /^I(\d+:\d+);/.exec(id)?.[1];
  return instance === undefined ? 0 : turnAbove(await readNode(file, instance), id) ?? 0;
}

export const propsCommand: Command = {
  usage: ['props <file.fig> <node> [--expand] [--json]   what to write for a node, apart from the spaces'],
  async run(args) {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { expand: { type: 'boolean' }, json: { type: 'boolean' } },
    });
    const { file, asked, rest, link } = await target(positionals);
    const node = asked[0]?.node;
    if (!file || !node || rest.length) throw new UsageError('props needs a file and a node');
    const { document, styles, components } = await readNodeAndNames(file, node);
    const context: Context = { styles, components, variables: {} };
    const above = await turnOfInstance(file, document.id);
    let answer = props(document, context, values.expand, above);
    // More reads of the file, only when something is not there: the values of a style, then the names of variables.
    const styled = answer.missingStyles.length > 0;
    if (styled) {
      context.styleNodes = await readStyleNodes(file, answer.missingStyles);
      answer = props(document, context, values.expand, above);
    }
    if (answer.ids.length) {
      // The variables of a style are not among those of the node: then every variable is read.
      Object.assign(context, await readVariables(file, styled ? undefined : node));
      answer = props(document, context, values.expand, above);
    }
    const render = (at: Props): string => {
      if (!values.json) return formatProps(at, file, link);
      const { ids: _, missingStyles: __, parts: ___, ...data } = at;
      return JSON.stringify(data);
    };
    const full = render(answer);
    // The entries under the node that was asked: each one can be asked alone.
    const [top] = answer.nodes as [NodeProps];
    if (!isOver(full) || !top.children.length) return full;
    const parts = answer.parts.map(({ id, type, name, at }) => {
      // Asked alone, the part is the node of the command: its own instance is open.
      const alone = props(find(document, id)!, context, values.expand);
      return { id, type, name, at, lines: countLines(alone.nodes), bytes: bytes(`${render(alone)}\n`) };
    });
    const reason = `the detail is ${bytes(full)} bytes, over ${MAX_BYTES}`;
    if (values.json) {
      return { full, map: JSON.stringify({ incomplete: { reason }, node: { id: top.id, name: top.name }, ...(answer.contract && { contract: brief(answer.contract) }), parts }) };
    }
    const line = formatProps({ ...answer, ...(answer.contract && { contract: brief(answer.contract) }), nodes: [{ ...top, children: [] }], styles: answer.styles.filter(([label]) => top.attributes.includes(label)), variables: [], components: [] }, file, link).split('\n').slice(1);
    return { full, map: [
      summary(answer, file, link),
      `incomplete: ${reason}. Ask one part at a time: props ${pathArgument(link ?? file)} <id>`,
      ...line,
      ...parts.map(p => `[${p.id}] ${p.type}${p.name === undefined ? '' : ` ${quote(p.name)}`}${p.at === undefined ? '' : ` at ${p.at}`}: ${p.lines} line${p.lines === 1 ? '' : 's'}, ${p.bytes} bytes`),
    ].join('\n') };
  },
};
