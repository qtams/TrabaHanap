import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiCheck, FiChevronDown } from 'react-icons/fi'

/**
 * A small dropdown: a button showing the current choice, and a popover list (in a portal, so table
 * scrolling and page animations can't clip it). options: [{ value, label, mark }] where mark is a
 * dot or logo element. Keyboard: arrows move, Enter picks, Escape closes.
 * multiple: value is a list; picking toggles and the list stays open. The option with value '' means
 * "all" and clears the list.
 */
export default function Picker({ value, options, onChange, label, disabled, className = '', compact = false, multiple = false }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const button = useRef(null)
  const list = useRef(null)
  const isOn = (v) => (multiple ? (v === '' ? !value.length : value.includes(v)) : v === value)
  const picked = multiple ? options.filter((o) => o.value !== '' && value.includes(o.value)) : []
  const current = multiple
    ? (picked.length ? { ...picked[0], label: picked.length > 1 ? `${picked[0].label} +${picked.length - 1}` : picked[0].label } : options[0])
    : (options.find((o) => o.value === value) ?? options[0])

  // Under the button, or above it when there's no room below; kept inside the screen.
  useLayoutEffect(() => {
    if (!open) return
    const r = button.current.getBoundingClientRect()
    const height = Math.min(options.length * 34 + 8, 320)
    const below = window.innerHeight - r.bottom > height + 8
    setPos({ left: Math.min(r.left, window.innerWidth - 220), top: below ? r.bottom + 4 : r.top - height - 4 })
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    list.current?.querySelector('[aria-selected="true"]')?.focus()
    const close = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return
      if (e.type === 'mousedown' && (list.current?.contains(e.target) || button.current?.contains(e.target))) return
      setOpen(false)
      if (e.type === 'keydown') button.current?.focus()
    }
    const shut = () => setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    window.addEventListener('scroll', shut, true)
    window.addEventListener('resize', shut)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
      window.removeEventListener('scroll', shut, true)
      window.removeEventListener('resize', shut)
    }
  }, [open])

  function onListKey(e) {
    const items = [...list.current.querySelectorAll('[role="option"]')]
    const i = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
    }
  }

  function pick(v) {
    if (multiple) {
      onChange(v === '' ? [] : value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
      return // stays open, to pick more
    }
    setOpen(false)
    button.current?.focus()
    if (v !== value) onChange(v)
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        className={`inline-flex items-center gap-1.5 rounded-md border text-[13px] whitespace-nowrap outline-none focus-visible:border-subtle focus-visible:ring-2 focus-visible:ring-ink/10 disabled:opacity-50 ${compact ? 'border-transparent px-2 py-1 hover:border-line' : 'border-line bg-surface px-2.5 py-1.5 hover:bg-hover'} ${open ? 'border-line bg-hover' : ''} ${className}`}
      >
        {current?.mark}
        <span>{current?.label}</span>
        <FiChevronDown className={`text-[12px] text-subtle transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && pos && createPortal(
        <ul
          ref={list}
          role="listbox"
          aria-multiselectable={multiple || undefined}
          aria-label={label}
          onKeyDown={onListKey}
          onClick={(e) => e.stopPropagation()}
          style={{ left: pos.left, top: pos.top }}
          className="drop-in fixed z-[60] max-h-80 min-w-[200px] overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-lg"
        >
          {options.map((o) => (
            <li
              key={o.value}
              role="option"
              aria-selected={isOn(o.value)}
              tabIndex={-1}
              onClick={() => pick(o.value)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(o.value))}
              className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] outline-none hover:bg-hover focus:bg-hover ${isOn(o.value) ? 'font-medium' : ''}`}
            >
              {o.mark}
              <span className="flex-1">{o.label}</span>
              {isOn(o.value) && <FiCheck className="text-[13px]" />}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </>
  )
}
