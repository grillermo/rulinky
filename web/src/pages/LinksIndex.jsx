import { useState, useEffect, useRef } from 'react'
import { useJSONForm, sendJSON } from '../api.js'
import { safeHref } from './safeHref.js'
import { isCreateShortcut } from './createShortcut.js'
import useRefTooltips from '../lib/useRefTooltips.js'

const TIMELINE_BASE = [173, 27, 26] // rgba(173, 27, 26, 1)
const TIMELINE_END = [205, 196, 196] // muted, for the far end of the gradient
const TIMELINE_MAX_RANGE = 6 // buckets: 0 = this month ... 6 = "6+ months ago"

function monthsAgoIndex(ms) {
  if (!ms) return TIMELINE_MAX_RANGE
  const date = new Date(ms)
  const now = new Date()
  const diff = (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth())
  return Math.min(Math.max(diff, 0), TIMELINE_MAX_RANGE)
}

function rangeLabel(range) {
  if (range === 0) return 'This month'
  if (range === TIMELINE_MAX_RANGE) return `${TIMELINE_MAX_RANGE}+ months ago`
  return `${range} month${range > 1 ? 's' : ''} ago`
}

function rangeColor(range) {
  const t = range / TIMELINE_MAX_RANGE
  const [r, g, b] = TIMELINE_BASE.map((start, i) => Math.round(start + (TIMELINE_END[i] - start) * t))
  return `rgb(${r}, ${g}, ${b})`
}

function buildTimelineGroups(items) {
  const groups = []
  items.forEach(link => {
    const range = monthsAgoIndex(link.updatedAtMs)
    const last = groups[groups.length - 1]
    if (last && last.range === range) {
      last.items.push(link)
    } else {
      groups.push({ range, items: [link] })
    }
  })
  return groups
}

// Renders an anchor only for http(s) URLs; anything else is plain text.
function LinkAnchor({ href, children, ...rest }) {
  if (!href) return <div {...rest}>{children}</div>
  return <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>{children}</a>
}

// The note area of a link card. Hovering it shows a pencil; clicking the
// pencil turns the note into a textarea, and leaving the textarea (a click
// outside, Tab, or Cmd/Ctrl+Enter) saves it. Escape cancels.
function NoteEditor({ note, onSave }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note || '')
  const cancelled = useRef(false)

  function startEditing() {
    cancelled.current = false
    setDraft(note || '')
    setEditing(true)
  }

  function finish() {
    setEditing(false)
    if (cancelled.current) return
    if (draft !== (note || '')) onSave(draft)
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      cancelled.current = true
      e.currentTarget.blur()
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.currentTarget.blur()
    }
  }

  if (editing) {
    return (
      <div data-ref="link-note" className="mt-2 px-4">
        <textarea
          data-ref="link-note-input"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={finish}
          onKeyDown={handleKeyDown}
          onFocus={e => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          autoFocus
          rows={Math.max(2, draft.split('\n').length)}
          placeholder="Add a note"
          className="w-full resize-y rounded-lg border border-gray-300 px-2 py-1.5 text-sm text-gray-700 shadow-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
        />
      </div>
    )
  }

  return (
    <div data-ref="link-note" className="group/note relative mt-2 flex min-h-6 items-start gap-2 px-4 text-sm text-gray-600">
      <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">{note}</div>
      <button
        type="button"
        data-ref="edit-note-button"
        onClick={startEditing}
        title={note ? 'Edit note' : 'Add note'}
        aria-label={note ? 'Edit note' : 'Add note'}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-gray-700 hover:cursor-pointer focus:opacity-100 group-hover/note:opacity-100"
      >
        <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13.5 3.5l3 3L7 16H4v-3z" />
          <line x1="11.5" y1="5.5" x2="14.5" y2="8.5" />
        </svg>
      </button>
    </div>
  )
}

const NO_LINKS = []

export default function LinksIndex({ links: linksProp, readCount = 0, unreadCount = 0, apiToken }) {
  useRefTooltips()
  const links = Array.isArray(linksProp) ? linksProp : NO_LINKS
  const [filter, setFilter] = useState('unread')
  const [query, setQuery] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [linksState, setLinksState] = useState(links)
  const [stickyReadIds, setStickyReadIds] = useState(() => new Set())
  const { data, setData, submit, processing, errors, reset } = useJSONForm({
    url: '',
    note: ''
  })

  useEffect(() => {
    setLinksState(links)
    setStickyReadIds(new Set())
  }, [links])

  const localReadCount = linksState.filter(l => l.read).length
  const localUnreadCount = linksState.length - localReadCount
  const displayedReadCount = linksState.length > 0 ? localReadCount : readCount
  const displayedUnreadCount = linksState.length > 0 ? localUnreadCount : unreadCount
  const displayedAllCount = linksState.length > 0 ? linksState.length : readCount + unreadCount

  const queryTerms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)

  const filteredLinks = linksState.filter(link => {
    const matchesTab = filter === 'all'
      ? true
      : filter === 'read'
        ? link.read
        : !link.read || stickyReadIds.has(link.id)
    if (!matchesTab) return false
    if (queryTerms.length === 0) return true
    const haystack = `${link.fullTitle || ''} ${link.note || ''} ${link.url || ''}`.toLowerCase()
    return queryTerms.every(term => haystack.includes(term))
  })

  function authToken() {
    return apiToken || ''
  }

  function setLinkReadState(id, nextRead, keepVisibleInUnread = false) {
    setLinksState(prev => prev.map(link => (link.id === id ? { ...link, read: nextRead } : link)))
    setStickyReadIds(prev => {
      const next = new Set(prev)
      if (!nextRead) {
        next.delete(id)
        return next
      }
      if (keepVisibleInUnread) {
        next.add(id)
      } else {
        next.delete(id)
      }
      return next
    })
  }

  function persistReadState(id, nextRead, keepalive = false) {
    return fetch('/api/links', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authToken()
      },
      body: JSON.stringify({ id, read: nextRead }),
      keepalive
    }).then(response => {
      if (!response.ok) {
        throw new Error('Failed to update link')
      }
    })
  }

  function handleDelete(e, id) {
    e.preventDefault()
    e.stopPropagation()
    const snapshot = linksState
    const stickySnapshot = stickyReadIds
    setLinksState(prev => prev.filter(l => l.id !== id))
    setStickyReadIds(prev => { const next = new Set(prev); next.delete(id); return next })
    fetch('/api/links', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: authToken() },
      body: JSON.stringify({ id })
    }).then(response => {
      if (!response.ok) throw new Error('Failed to delete link')
    }).catch(() => {
      setLinksState(snapshot)
      setStickyReadIds(stickySnapshot)
    })
  }

  function handleToggleRead(e, link) {
    e.preventDefault()
    e.stopPropagation()
    const nextRead = !link.read
    setLinkReadState(link.id, nextRead)
    persistReadState(link.id, nextRead).catch(() => {
      setLinkReadState(link.id, link.read, stickyReadIds.has(link.id))
    })
  }

  function handleSaveNote(link, nextNote) {
    const previous = link.note
    const setNote = value => setLinksState(prev => prev.map(l => (l.id === link.id ? { ...l, note: value } : l)))
    setNote(nextNote)
    fetch('/api/links', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: authToken() },
      body: JSON.stringify({ id: link.id, note: nextNote }),
      keepalive: true
    }).then(response => {
      if (!response.ok) throw new Error('Failed to update note')
    }).catch(() => setNote(previous))
  }

  function handleLinkClick(link) {
    if (link.read) return
    setLinkReadState(link.id, true, true)
    persistReadState(link.id, true, true).catch(() => {
      setLinkReadState(link.id, false)
    })
  }

  async function reloadLinks() {
    try {
      const response = await fetch('/', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      if (!response.ok) return
      const props = await response.json()
      if (!Array.isArray(props.links)) return
      setLinksState(props.links)
      setStickyReadIds(new Set())
    } catch {
      // keep the current list
    }
  }

  async function handleCreate(e) {
    e.preventDefault()
    if (processing) return
    const result = await submit('POST', '/links')
    if (!result.ok) return
    reset()
    setFilter('unread')
    setFormOpen(false)
    await reloadLinks()
  }

  function handleCreateShortcut(e) {
    if (!isCreateShortcut(e)) return
    handleCreate(e)
  }

  return (
    <main data-ref="links-page" className="min-h-screen bg-gray-100 text-gray-900 font-sans p-4 flex flex-col items-center">
      <div id="linksList" data-ref="links-card" className="bg-white rounded-lg shadow-lg p-6 w-full max-w-md">
        <header data-ref="page-header" className="relative text-center justify-center min-h-[70px] pb-6">
          <img
            src="https://guillermo-public.s3.us-east-1.amazonaws.com/file-to-s3-uploads/9253d692-d691-4b84-83e3-766c1b99f39b-Image.png?v=20260405"
            alt="Rulinky logo"
            data-ref="logo"
            className="h-auto w-auto inline-block max-w-[80px]"
          />
          <div data-ref="menu" className="absolute right-0 top-0">
            <button
              type="button"
              onClick={() => setMenuOpen(open => !open)}
              data-ref="menu-button"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition-colors hover:bg-gray-100 hover:cursor-pointer"
              aria-label="Menu"
              aria-haspopup="true"
              aria-expanded={menuOpen}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="3" y1="6" x2="17" y2="6" />
                <line x1="3" y1="10" x2="17" y2="10" />
                <line x1="3" y1="14" x2="17" y2="14" />
              </svg>
            </button>
            {menuOpen && (
              <div data-ref="menu-dropdown" className="absolute right-0 mt-2 w-40 rounded-lg border border-gray-200 bg-white py-1 text-left shadow-lg z-20">
                <button
                  type="button"
                  onClick={() => sendJSON('DELETE', '/auth')}
                  data-ref="sign-out-button"
                  className="block w-full px-4 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        </header>

        <div>
          <div data-ref="add-link-panel" className="mb-6 rounded-lg border border-gray-200">
            <button
              type="button"
              onClick={() => setFormOpen(open => !open)}
              data-ref="add-link-toggle-button"
              className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium text-gray-700 hover:cursor-pointer hover:bg-gray-50"
              aria-expanded={formOpen}
              aria-controls="add-link-form"
            >
              <span>Add link</span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`transition-transform ${formOpen ? 'rotate-180' : ''}`}
              >
                <polyline points="5 7.5 10 12.5 15 7.5" />
              </svg>
            </button>
            {formOpen && (
              <form
                id="add-link-form"
                data-ref="add-link-form"
                onSubmit={handleCreate}
                onKeyDown={handleCreateShortcut}
                className="space-y-3 border-t border-gray-200 p-3"
              >
                <div>
                  <label htmlFor="new-link-url" className="sr-only">Link URL</label>
                  <input
                    id="new-link-url"
                    data-ref="add-link-url-input"
                    type="url"
                    value={data.url}
                    onChange={e => setData('url', e.target.value)}
                    placeholder="https://example.com/article"
                    autoFocus
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  {errors.url && <p data-ref="add-link-error" className="mt-1 text-sm text-red-600">{errors.url}</p>}
                </div>
                <div>
                  <label htmlFor="new-link-note" className="sr-only">Note</label>
                  <textarea
                    id="new-link-note"
                    data-ref="add-link-note-input"
                    value={data.note}
                    onChange={e => setData('note', e.target.value)}
                    placeholder="Optional note"
                    rows={2}
                    className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  {errors.note && <p data-ref="add-link-error" className="mt-1 text-sm text-red-600">{errors.note}</p>}
                  {errors.base && <p data-ref="add-link-error" className="mt-1 text-sm text-red-600">{errors.base}</p>}
                </div>
                <button
                  type="submit"
                  data-ref="add-link-submit-button"
                  disabled={processing}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gray-900 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:opacity-50"
                >
                  {processing ? 'Saving...' : (
                    <>
                      <span>Add link</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-xs font-normal text-gray-300">Cmd+Enter</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          <div data-ref="search" className="relative mb-4">
            <label htmlFor="link-search" className="sr-only">Search links</label>
            <input
              id="link-search"
              data-ref="search-input"
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search links…"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 pr-9 text-sm shadow-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                data-ref="clear-search-button"
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 hover:cursor-pointer"
                aria-label="Clear search"
              >
                <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="5" y1="5" x2="15" y2="15" />
                  <line x1="15" y1="5" x2="5" y2="15" />
                </svg>
              </button>
            )}
          </div>

          <div data-ref="filter-tabs" className="flex p-1 bg-gray-100 rounded-lg mb-6 top-2 z-10 backdrop-blur-sm">
            <button
              onClick={() => setFilter('unread')}
              data-ref="unread-tab"
              className={`pl-3 flex-1 py-2 text-sm font-medium rounded-md transition-all hover:cursor-pointer ${
                filter === 'unread' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              Unread <span data-ref="tab-count">{displayedUnreadCount}</span>
            </button>
            <button
              onClick={() => setFilter('read')}
              data-ref="read-tab"
              className={`pl-3 flex-1 py-2 text-sm font-medium rounded-md transition-all hover:cursor-pointer ${
                filter === 'read' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              Read <span data-ref="tab-count">{displayedReadCount}</span>
            </button>
            <button
              onClick={() => setFilter('all')}
              data-ref="all-tab"
              className={`pl-3 flex-1 py-2 text-sm font-medium rounded-md transition-all hover:cursor-pointer ${
                filter === 'all' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              All <span data-ref="tab-count">{displayedAllCount}</span>
            </button>
          </div>

          <div data-ref="links-timeline" className="min-h-[50vh] flex flex-col">
            {filteredLinks.length === 0 ? (
              <div data-ref="links-empty" className="text-center py-12 text-gray-500">
                <p>No links found.</p>
              </div>
            ) : (
              buildTimelineGroups(filteredLinks).map(group => (
                <div key={`${group.range}-${group.items[0].id}`} data-ref="month-group">
                  <div data-ref="month-header" className="sticky top-0 z-10 flex items-center gap-2 bg-white/95 pb-1.5 pt-3 backdrop-blur-sm">
                    <span
                      data-ref="month-label"
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                      style={{ background: rangeColor(group.range) }}
                    >
                      {rangeLabel(group.range)}
                    </span>
                    <span className="h-px flex-1 bg-gray-200" />
                  </div>
                  {group.items.map(link => (
                    <div key={link.id} data-ref="link-row" className="relative flex gap-3">
                      <div data-ref="timeline-marker" className="relative flex w-5 shrink-0 justify-center">
                        <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-gray-200" />
                        <span
                          className="relative z-[1] mt-6 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-white shadow-sm"
                          style={{ background: rangeColor(group.range) }}
                        />
                      </div>
                      <div data-ref="link-card" className={`min-w-0 flex-1 py-2 rounded-xl border border-gray-200 transition-all${link.read ? ' bg-gray-100 opacity-60' : ''} link-wrapper`}>
                        <LinkAnchor
                          href={safeHref(link.url)}
                          data-ref="link-anchor"
                          data-link-id={link.id}
                          data-link-read={link.read ? '1' : '0'}
                          className="block p-4 active:scale-[0.98] cursor-pointer text-inherit no-underline hover:cursor-pointer"
                          onClick={() => handleLinkClick(link)}
                        >
                          <div className="flex justify-between items-start gap-3">
                            <div className="flex-1 min-w-0">
                              <h3
                                data-ref="link-title"
                                className="text-lg font-medium text-gray-900 break-all"
                                title={link.fullTitle}
                              >
                                {link.title}
                              </h3>
                            </div>
                            <div data-ref="link-actions" className="flex shrink-0 flex-col items-center gap-2">
                              <button
                                type="button"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-red-200 bg-red-50 text-sm transition-colors hover:bg-red-100"
                                data-ref="delete-link-button"
                                title="Delete link"
                                aria-label="Delete link"
                                onClick={e => handleDelete(e, link.id)}
                              >
                                🗑️
                              </button>
                              <button
                                type="button"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-sm transition-colors hover:bg-blue-100"
                                data-role="toggle-read"
                                data-ref="toggle-read-button"
                                title={link.read ? 'Mark as unread' : 'Mark as read'}
                                aria-label={link.read ? 'Mark as unread' : 'Mark as read'}
                                onClick={e => handleToggleRead(e, link)}
                              >
                                {link.read ? '📩' : '✅'}
                              </button>
                            </div>
                          </div>
                        </LinkAnchor>
                        <NoteEditor note={link.note} onSave={nextNote => handleSaveNote(link, nextNote)} />
                        <div data-ref="link-date" className="mt-2 px-4 text-xs text-gray-400">
                          {link.updatedAt}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </main>
  )
}
