import { io } from 'socket.io-client'

// The browser sends the HTTP-only cookie in the same-origin WebSocket handshake.
export const chatSocket = io({
  autoConnect: false,
  withCredentials: true,
  transports: ['websocket'],
})
