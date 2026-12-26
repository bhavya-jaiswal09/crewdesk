import { MessageSquare } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import ChatWindow from '../components/chat/ChatWindow'
import ConversationList from '../components/chat/ConversationList'
import { openDirectConversation } from '../services/chatService'
import { chatSocket } from '../services/socketService'
import { recheckSession, restoreSession } from '../store/sessionSlice'
import {
  chatConnectionChanged, confirmChatMessage, failChatMessage, queueChatMessage, refreshChatUnread,
} from '../store/chatSlice'

export default function MessagesPage() {
  const profile = useSelector((state) => state.session.profile)
  if (!profile?._id || !profile.isActive || !['admin', 'employee'].includes(profile.role)) return null
  return <Messages key={profile._id} userId={profile._id} />
}

function Messages({ userId }) {
  const dispatch = useDispatch()
  const { connection, pending, reconnectVersion, accessVersion, unreadVersion, generation } = useSelector((state) => state.chat)
  const [selected, setSelected] = useState(null)
  const [liveMessages, setLiveMessages] = useState([])
  const [notice, setNotice] = useState('')
  const [historyAttempt, setHistoryAttempt] = useState(0)
  const selectedId = useRef(null)
  const accessRevision = useRef(0)
  const contactRequest = useRef(null)
  const isMounted = useRef(false)

  const refreshList = useCallback(() => {
    dispatch(refreshChatUnread())
  }, [dispatch])

  const handleError = useCallback((error) => recheckSession(error, dispatch), [dispatch])

  const reconcilePending = useCallback((message) => {
    if (message.senderId !== userId || !message.clientMessageId) return
    dispatch(confirmChatMessage({ ...message, generation }))
  }, [dispatch, generation, userId])

  const recordSaved = useCallback((message) => {
    if (selectedId.current === message.conversationId) {
      setLiveMessages((current) => current.some((item) => item._id === message._id) ? current : [...current, message])
    }
  }, [])

  const closeUnavailable = useCallback((id) => {
    if (selectedId.current !== id) return
    selectedId.current = null
    setSelected(null)
    setLiveMessages([])
    setNotice('This conversation is no longer available.')
    refreshList()
  }, [refreshList])

  useEffect(() => {
    isMounted.current = true
    function accessChanged() {
      accessRevision.current++
      contactRequest.current?.abort()
      setLiveMessages([])
    }

    chatSocket.on('chat:message', recordSaved)
    chatSocket.on('chat:access-changed', accessChanged)
    return () => {
      isMounted.current = false
      contactRequest.current?.abort()
      chatSocket.off('chat:message', recordSaved)
      chatSocket.off('chat:access-changed', accessChanged)
    }
  }, [recordSaved])

  function selectConversation(conversation) {
    contactRequest.current?.abort()
    if (selectedId.current !== conversation?._id) setLiveMessages([])
    selectedId.current = conversation?._id ?? null
    setSelected(conversation)
    setNotice('')
  }

  async function selectContact(contact) {
    contactRequest.current?.abort()
    const controller = new AbortController()
    contactRequest.current = controller
    setNotice('')
    try {
      const conversation = await openDirectConversation(contact._id, controller.signal)
      if (controller.signal.aborted) return
      selectConversation(conversation)
      refreshList()
    } catch (error) {
      if (controller.signal.aborted) return
      setNotice('Could not open a conversation with this contact.')
      handleError(error)
    }
  }

  function sendMessage(message) {
    if (!chatSocket.connected) return false
    const revision = accessRevision.current
    const attemptId = crypto.randomUUID()
    dispatch(queueChatMessage({ ...message, senderId: userId, attemptId, error: '' }))
    chatSocket.timeout(6000).emit('chat:send', {
      conversationId: message.conversationId,
      content: message.content,
      clientMessageId: message.clientMessageId,
    }, (error, result) => {
      if (!error && result?.success) {
        reconcilePending(result.data)
        if (isMounted.current && revision === accessRevision.current) {
          recordSaved(result.data)
          refreshList()
        }
        return
      }
      dispatch(failChatMessage({
        attemptId, generation,
        error: error ? 'Delivery unconfirmed. Retry safely.' : result?.message ?? 'Could not send message.',
      }))
      if (!isMounted.current || revision !== accessRevision.current) return
      if (result?.code === 'CONVERSATION_NOT_FOUND') closeUnavailable(message.conversationId)
      if (result?.code === 'CONFLICT') setHistoryAttempt((value) => value + 1)
      if (['UNAUTHENTICATED', 'FORBIDDEN'].includes(result?.code)) dispatch(restoreSession({ recheck: true }))
    })
    return true
  }

  function startMessage(content) {
    if (!globalThis.crypto?.randomUUID) {
      setNotice('Use HTTPS or localhost to send messages.')
      return false
    }
    return sendMessage({ conversationId: selectedId.current, content, clientMessageId: crypto.randomUUID() })
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl leading-tight tracking-tight [font-family:var(--serif)] sm:text-4xl">Messages</h1>
        <div className="flex items-center gap-2 text-sm text-(--muted)">
          <span role="status" className="flex items-center gap-2">
            <span aria-hidden="true" className={`size-2 rounded-full ${connection === 'Connected' ? 'bg-emerald-600' : 'bg-stone-400'}`} />
            {connection}
          </span>
          {connection === 'Disconnected' && (
            <button type="button" className="action secondary" onClick={() => {
              dispatch(chatConnectionChanged('Connecting'))
              chatSocket.connect()
            }}>Reconnect</button>
          )}
        </div>
      </div>
      {notice && <p className="form-error mb-3" role="alert">{notice}</p>}
      <div className="grid h-[calc(100dvh-13rem)] min-h-[24rem] overflow-hidden rounded border border-(--rule) bg-white lg:h-[calc(100dvh-12rem)] lg:grid-cols-[minmax(15rem,19rem)_minmax(0,1fr)]">
        <div className={`min-h-0 min-w-0 lg:block lg:border-r lg:border-(--rule) ${selected ? 'hidden' : ''}`}>
          <ConversationList key={accessVersion + ':' + reconnectVersion} selectedId={selected?._id} refreshing={unreadVersion}
            onSelect={selectConversation} onContact={selectContact} onError={handleError} />
        </div>
        {selected ? (
          <ChatWindow key={selected._id + ':' + accessVersion} conversation={selected} userId={userId}
            liveMessages={liveMessages} pending={pending.filter((item) => item.conversationId === selected._id)}
            connected={connection === 'Connected'} refreshHistory={reconnectVersion + ':' + historyAttempt} accessRevision={accessRevision}
            onBack={() => selectConversation(null)} onSend={startMessage} onRetry={sendMessage}
            onUnavailable={closeUnavailable} onRead={refreshList} onError={handleError} onSaved={reconcilePending} />
        ) : (
          <div className="hidden place-content-center justify-items-center gap-3 bg-brand-cream/45 p-6 text-center text-(--muted) lg:grid">
            <MessageSquare size={26} aria-hidden="true" />
            <p className="text-sm">Select a conversation or search for a contact.</p>
          </div>
        )}
      </div>
    </>
  )
}
