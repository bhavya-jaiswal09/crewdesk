import api from './api'

export async function fetchChatContacts(params, signal) {
  const { data } = await api.get('/chat/contacts', { params, signal })
  return data
}

export async function openDirectConversation(contactId, signal) {
  const { data } = await api.post('/chat/conversations/direct', { contactId }, { signal })
  return data.data
}

export async function fetchTeamConversations(params, signal) {
  const { data } = await api.get('/chat/conversations/teams', { params, signal })
  return data
}

export async function fetchRecentConversations(params, signal) {
  const { data } = await api.get('/chat/conversations', { params, signal })
  return data
}

export async function fetchChatMessages(id, params, signal) {
  const { data } = await api.get(`/chat/conversations/${encodeURIComponent(id)}/messages`, {
    params: { limit: 30, ...params }, signal,
  })
  return data
}

export const EMPTY_CHAT_CURSOR = '1970-01-01T00:00:00.000Z|000000000000000000000000'

export async function recoverChatMessages(id, cursor, teamJoinedAt, signal) {
  let after = cursor
  const messages = []

  while (true) {
    const result = await fetchChatMessages(id, { after }, signal)
    if (result.conversation.teamJoinedAt !== teamJoinedAt) {
      // A rejoin can change the visible history even if the conversation ID stays the same.
      return { ...await fetchChatMessages(id, {}, signal), replace: true }
    }
    messages.push(...result.data)
    if (!result.pagination.hasMore) {
      return {
        ...result,
        data: messages,
        pagination: { ...result.pagination, after: result.pagination.after ?? after },
        replace: false,
      }
    }
    const next = result.pagination.after
    if (!next || next === after) throw new Error('Invalid chat recovery cursor')
    after = next
  }
}

export async function markChatRead(id, messageId, signal) {
  await api.put(`/chat/conversations/${encodeURIComponent(id)}/read-state`, { messageId }, { signal })
}

export async function fetchChatUnreadCount(signal) {
  const { data } = await api.get('/chat/unread-counts', { signal })
  return data.data.total
}
