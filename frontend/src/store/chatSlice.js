import { createSlice } from '@reduxjs/toolkit'

const initialState = {
  connection: 'Connecting',
  reconnectVersion: 0,
  accessVersion: 0,
  unreadVersion: 0,
  unread: null,
  pending: [],
  generation: 0,
}

const chat = createSlice({
  name: 'chat',
  initialState,
  reducers: {
    chatConnected(state) {
      state.connection = 'Connected'
      state.reconnectVersion++
      state.unreadVersion++
    },
    chatConnectionChanged(state, { payload }) {
      state.connection = payload
      if (payload !== 'Connected') {
        for (const message of state.pending) {
          if (!message.error) message.error = 'Delivery unconfirmed. Retry safely.'
        }
      }
    },
    chatAccessChanged(state) {
      state.accessVersion++
      state.unread = null
      state.unreadVersion++
    },
    refreshChatUnread(state) {
      state.unreadVersion++
    },
    setChatUnread(state, { payload }) {
      if (payload.generation === state.generation && payload.version === state.unreadVersion) {
        state.unread = payload.total
      }
    },
    queueChatMessage(state, { payload }) {
      state.pending = state.pending.filter((item) => item.clientMessageId !== payload.clientMessageId)
      state.pending.push(payload)
    },
    failChatMessage(state, { payload }) {
      if (payload.generation !== state.generation) return
      const message = state.pending.find((item) => item.attemptId === payload.attemptId)
      if (message) message.error = payload.error
    },
    confirmChatMessage(state, { payload }) {
      if (payload.generation !== undefined && payload.generation !== state.generation) return
      state.pending = state.pending.filter((item) => item.conversationId !== payload.conversationId ||
        item.senderId !== payload.senderId || item.clientMessageId !== payload.clientMessageId)
    },
    clearChat(state) {
      return { ...initialState, generation: state.generation + 1 }
    },
  },
})

export const {
  chatConnected, chatConnectionChanged, chatAccessChanged, refreshChatUnread, setChatUnread,
  queueChatMessage, failChatMessage, confirmChatMessage, clearChat,
} = chat.actions

export default chat.reducer
