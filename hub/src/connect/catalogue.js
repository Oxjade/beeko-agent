// Connections that somebody of this project tried, with the exact version.
// program: the lock file in hub/connections/<id> names every package in it with its checksum, and lock is the checksum of that file. hosts: all that it may reach in the network. key: the variable for the key that the person gives.
// reads: tools that only read, by our own test and not by their word, each with its print. Such a tool needs no yes for what the person wrote, as long as the print is the same.
/** @type {{ id: string, name: string, text: string, url?: string, folder?: string, lock?: string, program?: { file: string, env?: Record<string, string>, hosts?: string[], key?: string }, reads?: Record<string, string> }[]} */
export const tested = [
  {
    id: 'memory', name: 'Knowledge graph', text: 'Keeps people, things and how they belong together, in a file on your server. Made by the Model Context Protocol project. Tested with version 2.2.4.',
    program: { file: '@modelcontextprotocol/server-memory/dist/index.js', env: { MEMORY_FILE_PATH: '{data}/memory.jsonl' } }, lock: 'e4e05afb71441f114cb607807d31a0d86ad7ef99dc6b69c74c84bbceaade1bbb',
    reads: { read_graph: '0IhmmEMab0W5PFZYLDDBd6', search_nodes: 'lktZE4RDwsNymYZL0FhWUU', open_nodes: 'lDIWtiWJIdouHLvvQDnEoO' }, // Read in its code: they look into its own file and nothing else.
  },
];

// Services of others that say on their own pages how a program connects to them. The addresses and the ways in come from those pages, read on 25 December 2026. Nobody of this project tried them with a real account yet, and the app says so.
// way: 'signin' the person signs in there · 'key' they make a key there, and page is where. asks: what they could say first.
/** @type {{ id: string, name: string, text: string, url: string, way: 'signin'|'key', page?: string, asks: string[] }[]} */
export const known = [
  { id: 'notion', name: 'Notion', text: 'Your pages and databases', url: 'https://mcp.notion.com/mcp', way: 'signin', asks: ['Find my last notes in Notion'] },
  { id: 'github', name: 'GitHub', text: 'Your code, issues and pull requests', url: 'https://api.githubcopilot.com/mcp/', way: 'key', page: 'github.com/settings/personal-access-tokens', asks: ['Which issues wait for me on GitHub?'] },
  { id: 'linear', name: 'Linear', text: 'Your issues and projects', url: 'https://mcp.linear.app/mcp', way: 'signin', asks: ['What is assigned to me in Linear?'] },
  { id: 'sentry', name: 'Sentry', text: 'Errors in your programs', url: 'https://mcp.sentry.dev/mcp', way: 'signin', asks: ['Which errors are new in Sentry?'] },
];
