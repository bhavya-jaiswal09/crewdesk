import { ArrowLeft, LockKeyhole, Send } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EMPTY_CHAT_CURSOR, fetchChatMessages, markChatRead, recoverChatMessages } from '../../services/chatService'
import { conversationName, initials, mergeMessages } from './chatDisplay'

export default function ChatWindow({
  conversation, userId, liveMessages, pending, connected, refreshHistory, accessRevision,
  onBack, onSend, onRetry, onUnavailable, onRead, onError, onSaved,
}) {
  const id = conversation._id
  const [history, setHistory] = useState(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [latestVisible, setLatestVisible] = useState(false)
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' || !document.hidden)
  const scroller = useRef(null)
  const latestMarker = useRef(null)
  const olderRequest = useRef(null)
  const keepBottom = useRef(true)
  const previousHeight = useRef(null)
  const lastRead = useRef(null)
  const lastReadRequest = useRef(null)
  // Advance this cursor only from complete REST reads. A socket event could arrive after a missed message.
  const recoveryPosition = useRef(null)
  const scrollPosition = useRef(0)
  const displayedRevision = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    const revision = accessRevision.current
    async function loadHistory() {
      try {
        const position = recoveryPosition.current
        const result = position
          ? await recoverChatMessages(id, position.cursor, position.teamJoinedAt, controller.signal)
          : await fetchChatMessages(id, {}, controller.signal)
        if (controller.signal.aborted || revision !== accessRevision.current) return
        if (result.replace) keepBottom.current = true
        recoveryPosition.current = {
          cursor: result.pagination.after ?? EMPTY_CHAT_CURSOR,
          teamJoinedAt: result.conversation.teamJoinedAt,
        }
        setHistory((current) => {
          const sameMembership = current?.conversation.teamJoinedAt === result.conversation.teamJoinedAt
          const previous = sameMembership && !result.replace ? current : null
          return {
            ...result,
            revision: refreshHistory,
            data: mergeMessages(previous?.data ?? [], result.data),
            // The older-message cursor belongs to the start of what we already loaded.
            pagination: previous ? previous.pagination : result.pagination,
          }
        })
        for (const message of result.data) onSaved({ ...message, conversationId: id })
        setError('')
      } catch (requestError) {
        if (controller.signal.aborted || revision !== accessRevision.current) return
        if (requestError.response?.status === 404) onUnavailable(id)
        else setError('Could not load message history.')
        onError(requestError)
      }
    }
    loadHistory()
    return () => {
      controller.abort()
      olderRequest.current?.abort()
    }
  }, [id, refreshHistory, accessRevision, attempt, onUnavailable, onError, onSaved])

  async function loadOlder() {
    olderRequest.current?.abort()
    const controller = new AbortController()
    olderRequest.current = controller
    const revision = accessRevision.current
    setLoadingOlder(true)
    setError('')
    try {
      const result = await fetchChatMessages(id, { before: history.pagination.before }, controller.signal)
      if (controller.signal.aborted || revision !== accessRevision.current) return
      previousHeight.current = scroller.current.scrollHeight
      setHistory((current) => ({
        ...result, revision: current.revision, data: mergeMessages(result.data, current.data),
      }))
    } catch (requestError) {
      if (controller.signal.aborted || revision !== accessRevision.current) return
      if (requestError.response?.status === 404) onUnavailable(id)
      else setError('Could not load older messages.')
      onError(requestError)
    } finally {
      if (olderRequest.current === controller) setLoadingOlder(false)
    }
  }

  useLayoutEffect(() => {
    const element = scroller.current
    if (!element || history?.revision !== refreshHistory) return
    if (previousHeight.current !== null) {
      element.scrollTop += element.scrollHeight - previousHeight.current
      previousHeight.current = null
    } else if (keepBottom.current) {
      element.scrollTop = element.scrollHeight
    } else if (displayedRevision.current !== refreshHistory) {
      element.scrollTop = scrollPosition.current
    }
    displayedRevision.current = refreshHistory
  }, [history, liveMessages, pending, refreshHistory])

  useEffect(() => {
    const marker = latestMarker.current
    if (!marker) return
    const observer = new IntersectionObserver(([entry]) => setLatestVisible(entry.isIntersecting))
    observer.observe(marker)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    function updateVisibility() { setPageVisible(!document.hidden) }
    document.addEventListener('visibilitychange', updateVisibility)
    return () => document.removeEventListener('visibilitychange', updateVisibility)
  }, [])

  const verifiedHistory = history?.revision === refreshHistory ? history : null
  const joinedAt = verifiedHistory?.conversation.teamJoinedAt
  const visibleLive = joinedAt ? liveMessages.filter((message) => Date.parse(message.createdAt) > Date.parse(joinedAt)) : liveMessages
  const messages = verifiedHistory ? mergeMessages(verifiedHistory.data, visibleLive) : []
  const lastMessageId = messages.at(-1)?._id
  useEffect(() => {
    if (!latestVisible || !pageVisible || !lastMessageId || lastRead.current === lastMessageId) return
    const marker = latestMarker.current.getBoundingClientRect()
    const viewport = scroller.current.getBoundingClientRect()
    if (marker.bottom > Math.min(window.innerHeight, viewport.bottom) || marker.top < Math.max(0, viewport.top)) return
    const controller = new AbortController()
    const revision = accessRevision.current
    lastReadRequest.current = lastMessageId
    markChatRead(id, lastMessageId, controller.signal).then(() => {
      if (controller.signal.aborted || revision !== accessRevision.current || lastReadRequest.current !== lastMessageId) return
      lastRead.current = lastMessageId
      onRead()
    }).catch((requestError) => {
      if (!controller.signal.aborted && revision === accessRevision.current) onError(requestError)
    })
    return () => controller.abort()
  }, [latestVisible, pageVisible, id, lastMessageId, accessRevision, onRead, onError])

  const details = verifiedHistory?.conversation ?? conversation
  const canSend = Boolean(verifiedHistory) && connected && !details.readOnly
  const name = conversationName(details)

  function submit(event) {
    event.preventDefault()
    if (!canSend || !draft.trim()) return
    if (onSend(draft.trim())) setDraft('')
  }

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col bg-white" aria-label="Message thread">
      <div className="flex items-center gap-3 border-b border-(--rule) px-4 py-3">
        <button type="button" className="action secondary lg:hidden" aria-label="Back to conversations" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-sand text-sm font-bold" aria-hidden="true">{initials(name)}</span>
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{name}</h2>
          {details.readOnly && <p className="flex items-center gap-1 text-xs text-(--muted)"><LockKeyhole size={12} aria-hidden="true" /> Read-only</p>}
        </div>
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-brand-cream/45 p-4 sm:p-5"
        aria-label="Messages" tabIndex={0}
        onScroll={(event) => {
          if (!verifiedHistory) return
          const element = event.currentTarget
          scrollPosition.current = element.scrollTop
          keepBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 64
        }}>
        {error && (
          <div className="mb-3 flex flex-wrap items-center gap-2" role="alert">
            <span className="form-error">{error}</span>
            <button type="button" className="action secondary" onClick={() => {
              if (error.includes('older') && verifiedHistory) loadOlder()
              else setAttempt((value) => value + 1)
            }}>Retry</button>
          </div>
        )}
        {!verifiedHistory && !error && <p className="text-sm text-(--muted)" role="status">Loading messages…</p>}
        {verifiedHistory?.pagination.hasMore && (
          <div className="mb-3 text-center">
            <button type="button" className="action secondary" disabled={loadingOlder} onClick={loadOlder}>
              {loadingOlder ? 'Loading…' : 'Load older messages'}
            </button>
          </div>
        )}
        {verifiedHistory && !messages.length && <p className="text-center text-sm text-(--muted)">No messages yet.</p>}
        {messages.map((message, index) => {
          const own = message.senderId === userId
          const sentAt = new Date(message.createdAt)
          const day = sentAt.toDateString()
          const previousDay = index > 0 ? new Date(messages[index - 1].createdAt).toDateString() : null
          return (
            <div key={message._id}>
              {day !== previousDay && (
                <div className="my-3 flex items-center gap-3 text-xs text-(--muted)">
                  <span className="h-px flex-1 bg-(--rule)" />
                  {sentAt.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                  <span className="h-px flex-1 bg-(--rule)" />
                </div>
              )}
              <div className={`mb-2 flex ${own ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm sm:max-w-[75%] ${own ? 'bg-brand-navy text-white' : 'border border-(--rule) bg-white'}`}>
                  {!own && details.type === 'team' && <p className="mb-1 text-xs font-semibold text-(--accent)">{message.senderName ?? 'Unknown member'}</p>}
                  <p className="whitespace-pre-wrap wrap-anywhere">{message.content}</p>
                  <time dateTime={message.createdAt} className={`mt-1 block text-right text-[11px] ${own ? 'text-blue-100' : 'text-(--muted)'}`}>{sentAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time>
                </div>
              </div>
            </div>
          )
        })}
        <div ref={latestMarker} className="h-px" aria-hidden="true" />
        {verifiedHistory && pending.map((message) => (
          <div key={message.clientMessageId} className="mb-2 ml-auto w-fit max-w-[85%] rounded-lg border border-(--rule) bg-white px-3 py-2 text-sm">
            <p className="whitespace-pre-wrap wrap-anywhere">{message.content}</p>
            {message.error ? (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="form-error">{message.error}</span>
                <button type="button" className="font-semibold text-(--accent) underline" disabled={!canSend} onClick={() => onRetry(message)}>Retry</button>
              </div>
            ) : <p className="mt-1 text-xs text-(--muted)" role="status">Sending…</p>}
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="flex items-end gap-2 border-t border-(--rule) p-3 sm:p-4">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Write a message</span>
          <textarea rows={2} className="block w-full resize-none rounded border border-(--rule) px-3 py-2 text-sm"
            placeholder={details.readOnly ? 'This conversation is read-only' : 'Write a message'}
            disabled={details.readOnly} maxLength={2000} value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
            }}
          />
        </label>
        <button type="submit" className="action primary" disabled={!canSend || !draft.trim()}>
          <Send size={15} aria-hidden="true" /> Send
        </button>
      </form>
    </section>
  )
}
