import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import chat, {
  chatAccessChanged, chatConnected, chatConnectionChanged, clearChat,
  confirmChatMessage, failChatMessage, queueChatMessage, setChatUnread,
} from '../src/store/chatSlice.js'
import { mergeMessages } from '../src/components/chat/chatDisplay.js'

test('dashboard chat state preserves retries and ignores responses from a cleared session', () => {
  let state = chat(undefined, { type: 'fixture' })
  const generation = state.generation
  const pending = {
    conversationId: 'conversation', senderId: 'sender', clientMessageId: 'client-id',
    attemptId: 'first', content: 'Hello',
  }
  state = chat(state, chatConnected())
  state = chat(state, queueChatMessage(pending))
  state = chat(state, setChatUnread({ total: 8, generation, version: state.unreadVersion }))
  assert.equal(state.unread, 8)
  state = chat(state, chatConnectionChanged('Reconnecting'))
  assert.equal(state.pending[0].clientMessageId, pending.clientMessageId)
  assert.match(state.pending[0].error, /unconfirmed/)
  state = chat(state, chatConnected())
  assert.equal(state.reconnectVersion, 2)
  state = chat(state, queueChatMessage({ ...pending, attemptId: 'retry' }))
  state = chat(state, failChatMessage({ attemptId: 'first', generation, error: 'Old request' }))
  assert.equal(state.pending[0].error, undefined)
  state = chat(state, confirmChatMessage({ ...pending, senderId: 'different-user' }))
  assert.equal(state.pending.length, 1)
  state = chat(state, confirmChatMessage(pending))
  assert.deepEqual(state.pending, [])
  state = chat(state, chatAccessChanged())
  assert.equal(state.unread, null)
  assert.equal(state.accessVersion, 1)
  state = chat(state, setChatUnread({ total: 8, generation, version: state.unreadVersion - 1 }))
  assert.equal(state.unread, null)
  state = chat(state, clearChat())
  state = chat(state, queueChatMessage(pending))
  state = chat(state, confirmChatMessage({ ...pending, generation }))
  state = chat(state, setChatUnread({ total: 8, generation, version: state.unreadVersion }))
  assert.equal(state.pending.length, 1)
  assert.equal(state.unread, null)
  assert.equal(state.accessVersion, 0)
})

test('REST recovery follows every page and drops history after a team rejoin', async (t) => {
  const server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true },
  })
  t.after(() => server.close())
  const { default: api } = await server.ssrLoadModule('/src/services/api.js')
  const { EMPTY_CHAT_CURSOR, recoverChatMessages } = await server.ssrLoadModule('/src/services/chatService.js')
  const conversation = { _id: 'fixture', teamJoinedAt: '2026-01-01T00:00:00.000Z' }
  const messages = Array.from({ length: 125 }, (_, index) => ({
    _id: String(index + 1).padStart(3, '0'),
    createdAt: new Date(Date.UTC(2026, 0, 2, 0, 0, index)).toISOString(),
  }))
  const signal = new AbortController().signal
  const cursors = []
  api.defaults.adapter = async (config) => {
    assert.equal(config.url, '/chat/conversations/fixture/messages')
    assert.equal(config.signal, signal)
    assert.equal(config.params.limit, 30)
    const after = config.params.after
    cursors.push(after)
    const offset = after === EMPTY_CHAT_CURSOR ? 0 : Number(after)
    const data = messages.slice(offset, offset + config.params.limit)
    return {
      config,
      data: {
        data, conversation,
        pagination: { after: data.at(-1)?._id ?? null, hasMore: offset + data.length < messages.length },
      },
    }
  }
  const recovered = await recoverChatMessages('fixture', EMPTY_CHAT_CURSOR, conversation.teamJoinedAt, signal)
  assert.deepEqual(cursors, [EMPTY_CHAT_CURSOR, '030', '060', '090', '120'])
  assert.deepEqual(recovered.data, messages)
  assert.deepEqual(mergeMessages(recovered.data, [messages[30], messages[124]]), messages)
  const empty = await recoverChatMessages('fixture', recovered.pagination.after, conversation.teamJoinedAt, signal)
  assert.deepEqual(empty.data, [])
  assert.equal(empty.pagination.after, '125')

  const shortGap = await recoverChatMessages('fixture', '120', conversation.teamJoinedAt, signal)
  assert.deepEqual(shortGap.data, messages.slice(-5))

  const newConversation = { ...conversation, teamJoinedAt: '2026-01-02T00:00:30.000Z' }
  const rejoinCalls = []
  api.defaults.adapter = async (config) => {
    rejoinCalls.push(config.params.after)
    return { config, data: { data: messages.slice(-30), conversation: newConversation, pagination: { after: '125' } } }
  }
  const rejoined = await recoverChatMessages('fixture', '010', conversation.teamJoinedAt, signal)
  assert.deepEqual(rejoinCalls, ['010', undefined])
  assert.equal(rejoined.replace, true)
  assert.deepEqual(rejoined.data, messages.slice(-30))
})
