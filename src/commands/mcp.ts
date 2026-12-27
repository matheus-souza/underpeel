import { UsageError, type Command } from '../command.ts';

export const mcpCommand: Command<string> = {
  plain: true,
  usage: ['mcp   find, tree, measure, audit, render and review over MCP, on stdio'],
  async run(args) {
    if (args.length) throw new UsageError('mcp takes no arguments');
    // The SDK loads only here, so that the other commands start fast.
    const { serve } = await import('../mcp.ts');
    serve();
    // Stdout belongs to the protocol: there is no text to print. The server runs until its input ends.
    return '';
  },
};
