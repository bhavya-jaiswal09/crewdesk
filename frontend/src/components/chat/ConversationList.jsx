import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import {
  fetchChatContacts, fetchRecentConversations, fetchTeamConversations,
} from '../../services/chatService'
import { conversationName, initials } from './chatDisplay'

export default function ConversationList({ selectedId, refreshing, onSelect, onContact, onError }) {
  const [tab, setTab] = useState('direct')
  const [searchInput, setSearchInput] = useState('')
  const [contacts, setContacts] = useState(null)
  const [recent, setRecent] = useState(null)
  const [teams, setTeams] = useState(null)
  const unread = useSelector((state) => state.chat.unread)
  const [contactError, setContactError] = useState(false)
  const [recentError, setRecentError] = useState(false)
  const [teamError, setTeamError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const moreRequest = useRef(null)
  const contactSearch = useRef(null)
  const search = searchInput.trim()

  useEffect(() => {
    if (!search || search.length > 100) return
    const controller = new AbortController()
    contactSearch.current = controller
    const timer = setTimeout(async () => {
      try {
        const result = await fetchChatContacts({ search, page: 1 }, controller.signal)
        if (!controller.signal.aborted) setContacts(result)
      } catch (error) {
        if (controller.signal.aborted) return
        setContactError(true)
        onError(error)
      }
    }, 400)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [search, attempt, onError])

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const result = await fetchRecentConversations({}, controller.signal)
        if (controller.signal.aborted) return
        setRecent(result)
        setRecentError(false)
      } catch (error) {
        if (controller.signal.aborted) return
        setRecentError(true)
        onError(error)
      }
    }, 150)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [refreshing, attempt, onError])

  useEffect(() => {
    const controller = new AbortController()
    fetchTeamConversations({}, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setTeams(result)
      setTeamError(false)
    }).catch((error) => {
      if (controller.signal.aborted) return
      setTeamError(true)
      onError(error)
    })
    return () => controller.abort()
  }, [attempt, onError])

  useEffect(() => () => moreRequest.current?.abort(), [search, tab, refreshing, attempt])

  async function loadMore(kind) {
    moreRequest.current?.abort()
    const controller = new AbortController()
    moreRequest.current = controller
    setLoadingMore(true)
    try {
      let result
      let setResult
      if (kind === 'contacts') {
        result = await fetchChatContacts({ search, page: contacts.pagination.page + 1 }, controller.signal)
        setResult = setContacts
      } else if (kind === 'teams') {
        result = await fetchTeamConversations({ page: teams.pagination.page + 1 }, controller.signal)
        setResult = setTeams
      } else {
        result = await fetchRecentConversations({ before: recent.pagination.nextCursor }, controller.signal)
        setResult = setRecent
      }
      if (!controller.signal.aborted) {
        setResult((current) => current && ({
          ...result,
          data: [...new Map([...current.data, ...result.data].map((row) => [row._id, row])).values()],
        }))
      }
    } catch (error) {
      if (controller.signal.aborted) return
      if (kind === 'contacts') setContactError(true)
      else if (kind === 'teams') setTeamError(true)
      else setRecentError(true)
      onError(error)
    } finally {
      if (moreRequest.current === controller) setLoadingMore(false)
    }
  }

  function changeSearch(value) {
    if (value.trim() !== search) {
      contactSearch.current?.abort()
      moreRequest.current?.abort()
      setContacts(null)
      setContactError(false)
    }
    setSearchInput(value)
  }

  const recentRows = recent?.data ?? []
  const recentTeams = recentRows.filter((row) => row.type === 'team')
  const teamRows = [
    ...recentTeams, ...(teams?.data ?? []).filter((row) => !recentTeams.some((item) => item._id === row._id)),
  ]
  const rows = tab === 'teams' ? teamRows : recentRows.filter((row) => row.type === 'direct')
  const error = search ? contactError : recentError || (tab === 'teams' && teamError)
  const rowClass = 'flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-brand-cream'

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Conversation list">
      <div className="grid gap-3 border-b border-(--rule) p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Conversations</h2>
          {unread > 0 && <span className="text-xs font-semibold text-(--accent)">{unread} unread</span>}
        </div>
        <label className="relative block">
          <span className="sr-only">Search contacts</span>
          <Search size={16} aria-hidden="true" className="absolute top-3 left-3 text-(--muted)" />
          <input type="search" value={searchInput} onChange={(event) => changeSearch(event.target.value)}
            placeholder="Search contacts" className="w-full rounded border border-(--rule) bg-white py-2 pr-3 pl-9 text-sm" />
        </label>
        {!search && (
          <div className="grid grid-cols-2 gap-1 rounded bg-brand-cream p-1" aria-label="Conversation type">
            {[['direct', 'Direct'], ['teams', 'Teams']].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}
                className={`rounded px-2 py-2 text-sm font-semibold ${tab === value ? 'bg-white shadow-sm' : 'text-(--muted)'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="grid justify-items-start gap-2 px-4 py-3 text-sm" role="alert">
            <p className="form-error">Could not load {search ? 'contacts' : 'conversations'}.</p>
            <button type="button" className="action secondary" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
          </div>
        )}
        {search ? (
          search.length > 100 ? <p className="p-4 text-sm form-error">Use at most 100 characters.</p>
            : !contacts && !error ? <p className="p-4 text-sm text-(--muted)" role="status">Searching contacts…</p>
              : contacts?.data.length === 0 ? <p className="p-4 text-sm text-(--muted)">No matching contacts.</p>
                : contacts?.data.map((contact) => (
                  <button key={contact._id} type="button" className={rowClass} onClick={() => onContact(contact)}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-sand text-xs font-bold" aria-hidden="true">{initials(contact.name)}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{contact.name}</span>
                      <span className="text-xs text-(--muted)">{contact.role === 'admin' ? 'Organization admin' : 'Employee'}</span>
                    </span>
                  </button>
                ))
        ) : (
          <>
            {!error && !recent && (tab === 'direct' || !teams) && <p className="p-4 text-sm text-(--muted)" role="status">Loading conversations…</p>}
            {!error && (tab === 'direct' ? recent : teams) && !rows.length && (
              <p className="p-4 text-sm text-(--muted)">{tab === 'teams' ? 'No team conversations available.' : 'Search for a colleague to start a conversation.'}</p>
            )}
            {rows.map((row) => (
              <button key={row._id} type="button" aria-current={selectedId === row._id ? 'true' : undefined}
                className={`${rowClass} ${selectedId === row._id ? 'bg-brand-cream ring-1 ring-inset ring-(--rule)' : ''}`}
                onClick={() => onSelect(row)}>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-sand text-xs font-bold" aria-hidden="true">{initials(conversationName(row))}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{conversationName(row)}</span>
                    {row.lastMessageAt && <time dateTime={row.lastMessageAt} className="shrink-0 text-[11px] text-(--muted)">{new Date(row.lastMessageAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time>}
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-(--muted)">{row.preview?.content ?? (row.readOnly ? 'Read-only' : 'No messages yet')}</span>
                    {row.unreadCount > 0 && <span className="rounded-full bg-brand-navy px-1.5 text-xs font-semibold text-white" aria-label={row.unreadCount + ' unread'}>{row.unreadCount}</span>}
                  </span>
                </span>
              </button>
            ))}
          </>
        )}
        <div className="flex flex-wrap gap-2 p-3">
          {search && contacts?.pagination.hasMore && <button type="button" className="action secondary" disabled={loadingMore} onClick={() => loadMore('contacts')}>More contacts</button>}
          {!search && recent?.pagination.hasMore && <button type="button" className="action secondary" disabled={loadingMore} onClick={() => loadMore('recent')}>More recent</button>}
          {!search && tab === 'teams' && teams?.pagination.hasMore && <button type="button" className="action secondary" disabled={loadingMore} onClick={() => loadMore('teams')}>More teams</button>}
        </div>
      </div>
    </section>
  )
}
