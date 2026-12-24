// PROTOTYPE. Does Claude Code answer when it runs as the container's root, as the app does under rootless Podman?
import { query } from '@anthropic-ai/claude-agent-sdk'; import fs from 'node:fs'
fs.mkdirSync('/tmp/e', { recursive: true })
const options = { model: 'claude-haiku-5-5', systemPrompt: 'Be brief.', tools: [], settingSources: [], strictMcpConfig: true, maxTurns: 1, cwd: '/tmp/e', persistSession: false }
for await (const m of query({ prompt: 'Reply with the word ready.', options })) if (m.type === 'result') console.log('claude as container root:', m.is_error ? 'ERROR ' + m.result : m.result)
