import test from 'node:test'
import assert from 'node:assert/strict'
import { clientConfig } from '../public/client-config.js'
const paths = [
  [
    '/Applications/Reflex Desk.app/Contents/MacOS/reflexdesk',
    '/Applications/Reflex Desk.app/Contents/MacOS/reflexdesk',
  ],
  [
    String.raw`\\?\C:\Program Files\ReflexDesk\reflexdesk.exe`,
    String.raw`C:\Program Files\ReflexDesk\reflexdesk.exe`,
  ],
  [String.raw`D:\Local "Dev" Apps\reflexdesk.exe`, String.raw`D:\Local "Dev" Apps\reflexdesk.exe`],
  ['/opt/Édition/chairs & (tables)/reflexdesk', '/opt/Édition/chairs & (tables)/reflexdesk'],
]
test('MCP copy formats preserve spaces, unicode and path escapes without credentials', () => {
  for (const [raw, command] of paths) {
    const args = ['mcp']
    const launch = { command: raw, args, token: 'ignored-secret', env: { foo: 'ignored-secret' } }
    assert.deepEqual(JSON.parse(clientConfig('desktop', launch)), {
      mcpServers: { reflexdesk: { command, args } },
    })
    assert.deepEqual(JSON.parse(clientConfig('editor', launch)), {
      servers: { reflexdesk: { type: 'stdio', command, args } },
    })
    const [header, path, argv] = clientConfig('toml', launch).split('\n')
    assert.equal(header, '[mcp_servers.reflexdesk]')
    assert.equal(JSON.parse(path.slice('command = '.length)), command)
    assert.deepEqual(JSON.parse(argv.slice('args = '.length)), args)
    assert.equal(clientConfig('command', launch), command)
  }
})
test('MCP copy refuses command injection and unexpected arguments', () => {
  for (const launch of [
    null,
    {},
    { command: 'invalid\nprogram', args: ['mcp'] },
    { command: 'program', args: ['mcp', '--force'] },
    { command: 'program', args: ['run'] },
  ]) {
    assert.throws(() => clientConfig('toml', launch))
  }
  assert.throws(() => clientConfig('legacy', { command: 'program', args: ['mcp'] }))
})
