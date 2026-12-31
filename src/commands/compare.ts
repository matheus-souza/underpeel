import { parseArgs } from 'node:util';
import { UsageError, type Command } from '../command.ts';
import { compare, formatComparison } from '../compare.ts';
import type { DesignNode } from '../node.ts';
import { HOLDERS, screens } from '../screens.ts';
import { idArgument, nodeArguments, pathArgument } from '../text.ts';
import { readNodesAndNames, readStyleNodes, readVariables } from '../engine.ts';
import { props, type Context } from '../props.ts';
import { isFigmaLink, labelled, parseLink, target, type Asked } from '../target.ts';

/**
 * The error of a section as the base, with the command to run. With the link of a section and then the nodes, the person
 * meant the link as the file: the first node is the base. Else `screens` suggests the base.
 */
function sectionBase(file: string, link: string | undefined, documents: DesignNode[], asked: Asked[], linkFirst: boolean): string {
  const [holder, ...others] = documents.map((document, i) => ({ id: document.id, type: document.type, label: asked[i]!.label }));
  const wrong = `the base is one screen, not a ${holder!.type.toLowerCase().replaceAll('_', ' ')}`;
  const command = (base: { id: string; label?: string | undefined }, rest: { id: string; label?: string | undefined }[]): string => {
    const named = (label: string | undefined, plain: string, id: string): string =>
      label === undefined ? plain : pathArgument(`${label}=${id}`);
    const first = base.label === undefined ? nodeArguments(file, base.id, link)
      // The label and the link are one argument.
      : link === undefined ? `${pathArgument(file)} ${pathArgument(`${base.label}=${base.id}`)}`
        : pathArgument(`${base.label}=${link}?node-id=${encodeURIComponent(base.id.replaceAll(':', '-'))}`);
    return `underpeel compare ${[first, ...rest.map(o => named(o.label, idArgument(o.id), o.id))].join(' ')}`;
  };
  const [second, ...after] = others;
  if (linkFirst && second && after.length && !HOLDERS.has(second.type)) {
    return `${wrong}. For the link as the file and ${second.id} as the base, run: ${command(second, after)}`;
  }
  const { groups } = screens([{ document: documents[0]! }]);
  const group = groups.find(g => others.some(o => g.screens.includes(o.id)));
  if (group) {
    const given = others.filter(o => o.id !== group.base);
    const rest = given.length ? given : group.screens.slice(1, 4).map(id => ({ id }));
    return `${wrong}. \`screens\` suggests the base ${group.base}${group.guess ? ' (guess)' : ''}, run: ${command({ id: group.base }, rest)}`;
  }
  return `${wrong}: \`screens\` finds no group with ${others.map(o => o.id).join(' ')}. `
    + `Choose the base with \`underpeel screens ${nodeArguments(file, holder!.id, link)}\``;
}

export const compareCommand: Command<string> = {
  usage: ['compare <file.fig> <base> <other>... [--json]   what changes from the base in each other screen or part'],
  async run(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { json: { type: 'boolean' } } });
    const { file, asked, link, linked } = await target(positionals, { nodes: 'all', labels: true });
    if (!file || asked.length < 2) throw new UsageError('compare needs a file, a base and one or more others');
    // One read of the file for every node.
    const { documents, styles, components } = await readNodesAndNames(file, asked.map(a => a.node), true);
    if (HOLDERS.has(documents[0]!.type)) {
      // A first link with a node-id was the base of the person. Over MCP, a link that gives only the file has none.
      const [first] = positionals as [string];
      const linkFirst = linked && isFigmaLink(first) && parseLink(labelled(first).node).node !== undefined;
      throw new Error(sectionBase(file, link, documents, asked, linkFirst));
    }
    const context: Context = { styles, components, variables: {} };
    // As in `props`: more reads only when something is not there, the values of the styles and the names of variables.
    const read = () => documents.map(document => props(document, context, true));
    const missing = [...new Set(read().flatMap(a => a.missingStyles))];
    if (missing.length) context.styleNodes = await readStyleNodes(file, missing);
    if (read().some(a => a.ids.length)) Object.assign(context, await readVariables(file));
    const [base, ...others] = documents.map((document, i) => {
      const { label } = asked[i]!;
      return { document, ...(label === undefined ? {} : { label }) };
    });
    const answer = compare(base!, others, context);
    return values.json ? JSON.stringify(answer) : formatComparison(answer);
  },
};
