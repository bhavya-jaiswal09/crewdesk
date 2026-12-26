import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import DashboardHeader from '../components/dashboard/DashboardHeader'
import Sidebar from '../components/dashboard/Sidebar'
import { recheckSession, restoreSession, signOut } from '../store/sessionSlice'
import {
  chatAccessChanged, chatConnected, chatConnectionChanged, clearChat,
  confirmChatMessage, refreshChatUnread, setChatUnread,
} from '../store/chatSlice'
import { fetchChatUnreadCount } from '../services/chatService'

export default function DashboardLayout({
  profile,
  roleLabel,
  sectionTitle,
  pageTitle,
  navigation,
  children,
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const dispatch = useDispatch()
  const { signingOut, error } = useSelector((state) => state.session)
  const unreadVersion = useSelector((state) => state.chat.unreadVersion)
  const generation = useSelector((state) => state.chat.generation)
  const chatUserId = profile?.isActive && ['admin', 'employee'].includes(profile.role) ? profile._id : null

  useEffect(() => {
    if (!chatUserId) return
    let socket
    let cancelled = false

    function refreshUnread() { dispatch(refreshChatUnread()) }
    function connected() { dispatch(chatConnected()) }
    function disconnected(reason) {
      dispatch(chatConnectionChanged(socket.active ? 'Reconnecting' : 'Disconnected'))
      if (reason === 'io server disconnect') dispatch(restoreSession({ recheck: true }))
    }
    function connectionError(error) {
      dispatch(chatConnectionChanged(socket.active ? 'Reconnecting' : 'Disconnected'))
      if (error.message === 'Chat authentication failed') dispatch(restoreSession({ recheck: true }))
    }
    function messageReceived(message) {
      if (message.senderId === chatUserId) dispatch(confirmChatMessage(message))
      refreshUnread()
    }
    function accessChanged() { dispatch(chatAccessChanged()) }

    import('../services/socketService').then(({ chatSocket }) => {
      if (cancelled) return
      socket = chatSocket
      socket.on('connect', connected)
      socket.on('disconnect', disconnected)
      socket.on('connect_error', connectionError)
      socket.on('chat:message', messageReceived)
      socket.on('chat:unread-changed', refreshUnread)
      socket.on('chat:access-changed', accessChanged)
      window.addEventListener('focus', refreshUnread)
      socket.connect()
    }).catch(() => {
      if (!cancelled) dispatch(chatConnectionChanged('Disconnected'))
    })
    return () => {
      cancelled = true
      socket?.off('connect', connected)
      socket?.off('disconnect', disconnected)
      socket?.off('connect_error', connectionError)
      socket?.off('chat:message', messageReceived)
      socket?.off('chat:unread-changed', refreshUnread)
      socket?.off('chat:access-changed', accessChanged)
      window.removeEventListener('focus', refreshUnread)
      socket?.disconnect()
      dispatch(clearChat())
    }
  }, [chatUserId, dispatch])

  useEffect(() => {
    if (!chatUserId) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const total = await fetchChatUnreadCount(controller.signal)
        if (!controller.signal.aborted) dispatch(setChatUnread({ total, generation, version: unreadVersion }))
      } catch (requestError) {
        if (!controller.signal.aborted) {
          dispatch(setChatUnread({ total: null, generation, version: unreadVersion }))
          recheckSession(requestError, dispatch)
        }
      }
    }, 150)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [chatUserId, dispatch, generation, unreadVersion])

  return (
    <div className="min-h-svh bg-brand-cream lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <DashboardHeader
        profile={profile}
        roleLabel={roleLabel}
        sectionTitle={sectionTitle}
        pageTitle={pageTitle}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
      />

      <div
        id="dashboard-sidebar"
        className={`${sidebarOpen ? 'block' : 'hidden'} lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:block lg:sticky lg:top-0 lg:h-svh lg:self-start`}
      >
        <Sidebar
          sectionTitle={sectionTitle}
          profile={profile}
          error={error}
          signingOut={signingOut}
          onSignOut={() => dispatch(signOut())}
        >
          {navigation}
        </Sidebar>
      </div>

      <main className="min-w-0 px-5 py-9 sm:px-8 lg:col-start-2 lg:px-10 lg:py-12">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  )
}
