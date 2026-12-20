import { icon, safe } from './layout.js'

const ITEM_HEIGHT = 30
const MENU_PAD = 10
const MAX_MENU_HEIGHT = 316

// Only controls that misposition or flip upward under WebKitGTK on Wayland:
// the floating widget controls sheet (#widget-planner, #widget-voice) and
// the top console header model selector (#vessel).
export const WAYLAND_SELECT_IDS = Object.freeze({
  widget: Object.freeze(['widget-planner', 'widget-voice']),
  console: Object.freeze(['vessel']),
})

export function affectedWaylandSelects(surface, root = document) {
  const ids = WAYLAND_SELECT_IDS[surface]
  if (!ids || !root) return []
  return ids
    .map((id) => root.getElementById?.(id) || root.querySelector?.(`#${id}`))
    .filter((el) => el && el.tagName === 'SELECT')
}

export function placeSelectMenu({
  rect,
  viewportWidth,
  viewportHeight,
  desiredHeight,
  preferDown = true,
  bottomMargin = 10,
}) {
  const maxWidth = Math.max(120, viewportWidth - 16)
  const width = Math.min(Math.max(Math.ceil(rect.width), 196), maxWidth)
  const left = Math.max(8, Math.min(Math.round(rect.left), Math.round(viewportWidth - width - 8)))
  const spaceBelow = Math.max(0, viewportHeight - rect.bottom - bottomMargin)
  const spaceAbove = Math.max(0, rect.top - 10)
  const openBelow = preferDown || spaceBelow >= 140 || spaceBelow >= spaceAbove
  const cap = Math.min(MAX_MENU_HEIGHT, Math.max(48, desiredHeight || MAX_MENU_HEIGHT))
  const available = Math.floor(openBelow ? spaceBelow : spaceAbove)
  const maxHeight = Math.max(48, Math.min(cap, available > 0 ? available : cap))
  if (openBelow) {
    return {
      direction: 'down',
      left,
      width,
      top: Math.round(rect.bottom + 4),
      bottom: null,
      maxHeight,
    }
  }
  return {
    direction: 'up',
    left,
    width,
    top: null,
    bottom: Math.round(viewportHeight - rect.top + 4),
    maxHeight,
  }
}

let nextId = 0

function labelTextWithoutControl(label, control) {
  const clone = label.cloneNode(true)
  clone.querySelectorAll('select, button, .choice').forEach((node) => node.remove())
  const text = clone.textContent.trim()
  if (text) return text
  return control.getAttribute('aria-label') || ''
}

function copyAccessibleLabel(select, trigger, menu) {
  const labelledBy = select.getAttribute('aria-labelledby')
  if (labelledBy) {
    trigger.setAttribute('aria-labelledby', labelledBy)
    menu.setAttribute('aria-labelledby', labelledBy)
    trigger.removeAttribute('aria-label')
    menu.removeAttribute('aria-label')
    return
  }
  const ariaLabel = select.getAttribute('aria-label')
  if (ariaLabel) {
    trigger.setAttribute('aria-label', ariaLabel)
    menu.setAttribute('aria-label', ariaLabel)
    trigger.removeAttribute('aria-labelledby')
    menu.removeAttribute('aria-labelledby')
    return
  }
  const labels = select.labels ? [...select.labels] : []
  if (labels.length) {
    const wrapping = labels.some((label) => label.contains(select))
    if (wrapping) {
      const text = labels.map((label) => labelTextWithoutControl(label, select)).filter(Boolean).join(' ')
      if (text) {
        trigger.setAttribute('aria-label', text)
        menu.setAttribute('aria-label', text)
        trigger.removeAttribute('aria-labelledby')
        menu.removeAttribute('aria-labelledby')
        return
      }
    } else {
      const ids = labels.map((label) => {
        if (!label.id) label.id = `wayland-select-label-${++nextId}`
        return label.id
      })
      const joined = ids.join(' ')
      trigger.setAttribute('aria-labelledby', joined)
      menu.setAttribute('aria-labelledby', joined)
      trigger.removeAttribute('aria-label')
      menu.removeAttribute('aria-label')
      return
    }
  }
  trigger.removeAttribute('aria-label')
  trigger.removeAttribute('aria-labelledby')
  menu.removeAttribute('aria-label')
  menu.removeAttribute('aria-labelledby')
}

function optionSignature(select) {
  return [...select.options]
    .map((opt) => `${opt.value}\u0000${opt.textContent}\u0000${opt.disabled ? 1 : 0}`)
    .join('\u0001')
}

export function installWaylandSelects({ selects = [], preferDown = true, onOpen, onClose } = {}) {
  const entries = new Map()
  let active = null
  let activeIndex = -1
  let expectedViewportHeight = 0
  let expectedBottomMargin = 10
  let typeQuery = ''
  let typeTimer = 0
  let openListenersAttached = false

  const optionNodes = (entry = active) => (entry ? [...entry.menu.querySelectorAll('[role="option"]')] : [])

  function firstEnabledIndex(nodes) {
    return nodes.findIndex((node) => node.getAttribute('aria-disabled') !== 'true')
  }

  function lastEnabledIndex(nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i].getAttribute('aria-disabled') !== 'true') return i
    }
    return -1
  }

  function setHighlight(index, scroll = true) {
    if (!active) return
    const nodes = optionNodes(active)
    if (!nodes.length) return
    const next = Math.max(0, Math.min(index, nodes.length - 1))
    if (nodes[next]?.getAttribute('aria-disabled') === 'true') return
    activeIndex = next
    nodes.forEach((node, i) => node.classList.toggle('active', i === activeIndex))
    active.trigger.setAttribute('aria-activedescendant', nodes[activeIndex].id)
    if (scroll) nodes[activeIndex]?.scrollIntoView?.({ block: 'nearest' })
  }

  function moveHighlight(step) {
    const nodes = optionNodes()
    if (!nodes.length) return
    const dir = step >= 0 ? 1 : -1
    let idx = activeIndex
    if (idx < 0) {
      const start = dir > 0 ? firstEnabledIndex(nodes) : lastEnabledIndex(nodes)
      if (start >= 0) setHighlight(start)
      return
    }
    for (let next = idx + dir; next >= 0 && next < nodes.length; next += dir) {
      if (nodes[next].getAttribute('aria-disabled') !== 'true') {
        setHighlight(next)
        return
      }
    }
  }

  function moveByPage(direction) {
    const nodes = optionNodes()
    if (!nodes.length) return
    const target = Math.max(0, Math.min(nodes.length - 1, activeIndex + direction * 5))
    const dir = direction >= 0 ? 1 : -1
    for (let i = target; i >= 0 && i < nodes.length; i += dir) {
      if (nodes[i].getAttribute('aria-disabled') !== 'true') {
        setHighlight(i)
        return
      }
    }
    for (let i = target; i >= 0 && i < nodes.length; i -= dir) {
      if (nodes[i].getAttribute('aria-disabled') !== 'true') {
        setHighlight(i)
        return
      }
    }
  }

  function findMatch(nodes, query, startAfter = -1) {
    const q = query.toLowerCase()
    const total = nodes.length
    const start = startAfter >= 0 ? (startAfter + 1) % total : 0
    for (let offset = 0; offset < total; offset++) {
      const idx = (start + offset) % total
      const node = nodes[idx]
      if (node.getAttribute('aria-disabled') === 'true') continue
      if (node.textContent.trim().toLowerCase().startsWith(q)) return idx
    }
    return -1
  }

  function typeahead(char) {
    const nodes = optionNodes()
    if (!nodes.length) return -1
    const lower = char.toLowerCase()
    typeQuery += lower
    clearTimeout(typeTimer)
    typeTimer = setTimeout(() => {
      typeQuery = ''
    }, 550)
    const repeated = typeQuery.length > 1 && [...typeQuery].every((c) => c === lower)
    if (repeated) return findMatch(nodes, lower, activeIndex)
    const exact = findMatch(nodes, typeQuery, -1)
    if (exact >= 0) return exact
    if (typeQuery.length > 1) {
      typeQuery = lower
      return findMatch(nodes, lower, activeIndex)
    }
    return -1
  }

  function positionMenu() {
    if (!active) return
    const rect = active.trigger.getBoundingClientRect()
    if (!rect.width && !rect.height) {
      close({ restore: true, focus: false })
      return
    }
    const desiredHeight = Math.min(
      MAX_MENU_HEIGHT,
      active.select.options.length * ITEM_HEIGHT + MENU_PAD,
    )
    const viewportHeight = Math.max(window.innerHeight, expectedViewportHeight || 0)
    const box = placeSelectMenu({
      rect,
      viewportWidth: window.innerWidth,
      viewportHeight,
      desiredHeight,
      preferDown,
      bottomMargin: expectedBottomMargin,
    })
    active.menu.style.left = `${box.left}px`
    active.menu.style.width = `${box.width}px`
    active.menu.style.maxHeight = `${box.maxHeight}px`
    if (box.direction === 'down') {
      active.menu.style.top = `${box.top}px`
      active.menu.style.bottom = ''
    } else {
      active.menu.style.top = ''
      active.menu.style.bottom = `${box.bottom}px`
    }
    active.menu.dataset.direction = box.direction
  }

  function onOutsidePointer(e) {
    if (!active) return
    if (active.trigger.contains(e.target) || active.menu.contains(e.target)) return
    close({ restore: true, focus: false })
  }

  function onOutsideFocus(e) {
    if (!active) return
    if (active.trigger.contains(e.target) || active.menu.contains(e.target)) return
    close({ restore: true, focus: false })
  }

  function onScroll(e) {
    if (!active) return
    if (e.target !== active.menu && !active.menu.contains(e.target)) positionMenu()
  }

  function onResize() {
    if (active) positionMenu()
  }

  function onWindowBlur() {
    if (active) close({ restore: true, focus: false })
  }

  function attachOpenListeners() {
    if (openListenersAttached) return
    openListenersAttached = true
    document.addEventListener('pointerdown', onOutsidePointer, true)
    document.addEventListener('focusin', onOutsideFocus, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onWindowBlur)
  }

  function detachOpenListeners() {
    if (!openListenersAttached) return
    openListenersAttached = false
    document.removeEventListener('pointerdown', onOutsidePointer, true)
    document.removeEventListener('focusin', onOutsideFocus, true)
    document.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('blur', onWindowBlur)
  }

  function renderOptions(entry) {
    const { select, menu, listboxId } = entry
    entry.signature = optionSignature(select)
    entry.selectedValue = select.value
    menu.innerHTML = [...select.options]
      .map((opt, idx) => {
        const selected = opt.value === select.value
        const disabled = opt.disabled ? ' aria-disabled="true"' : ''
        return `<div class="choice-option" role="option" id="${safe(listboxId)}-opt-${idx}" data-index="${idx}" data-value="${safe(opt.value)}" aria-selected="${selected}"${disabled}><span>${safe(opt.textContent)}</span>${selected ? icon('check') : ''}</div>`
      })
      .join('')
  }

  function syncEntry(entry) {
    const { select, trigger, valueEl, menu } = entry
    copyAccessibleLabel(select, trigger, menu)
    trigger.disabled = select.disabled
    const selectedOption = select.selectedOptions?.[0] || select.options[select.selectedIndex]
    valueEl.textContent = selectedOption ? selectedOption.textContent : ''
    const sig = optionSignature(select)
    if (sig !== entry.signature || select.value !== entry.selectedValue) {
      renderOptions(entry)
      if (active === entry) {
        const nodes = optionNodes(entry)
        const nextIdx =
          activeIndex >= 0 &&
          activeIndex < nodes.length &&
          nodes[activeIndex].getAttribute('aria-disabled') !== 'true'
            ? activeIndex
            : select.selectedIndex >= 0 &&
                nodes[select.selectedIndex]?.getAttribute('aria-disabled') !== 'true'
              ? select.selectedIndex
              : firstEnabledIndex(nodes)
        if (nextIdx >= 0) setHighlight(nextIdx, false)
      }
    }
    if (active === entry && (select.disabled || !select.isConnected || !trigger.getClientRects().length)) {
      close({ restore: true, focus: false })
    }
  }

  function close({ restore = true, focus = false } = {}) {
    if (!active) return
    const entry = active
    active = null
    activeIndex = -1
    expectedViewportHeight = 0
    expectedBottomMargin = 10
    typeQuery = ''
    clearTimeout(typeTimer)
    detachOpenListeners()
    entry.menu.hidden = true
    entry.trigger.setAttribute('aria-expanded', 'false')
    entry.trigger.removeAttribute('aria-activedescendant')
    entry.wrapper.classList.remove('choice-open')
    onClose?.({ select: entry.select, trigger: entry.trigger, restore })
    if (focus && entry.trigger.isConnected && !entry.trigger.disabled) {
      entry.trigger.focus({ preventScroll: true })
    }
  }

  function commit(entry, value) {
    if (entry !== active) return
    if (
      entry.select.disabled ||
      !entry.select.isConnected ||
      !Array.from(entry.select.options).some((opt) => opt.value === value && !opt.disabled)
    ) {
      close({ restore: true, focus: false })
      return
    }
    const changed = entry.select.value !== value
    entry.select.value = value
    syncEntry(entry)
    close({ restore: true, focus: true })
    if (changed) {
      entry.select.dispatchEvent(new Event('input', { bubbles: true }))
      entry.select.dispatchEvent(new Event('change', { bubbles: true }))
      queueMicrotask(() => {
        if (entries.has(entry.select)) syncEntry(entry)
      })
    }
  }

  function commitActive() {
    if (!active) return
    const node = optionNodes(active)[activeIndex]
    if (node && node.getAttribute('aria-disabled') !== 'true') {
      commit(active, node.dataset.value)
    }
  }

  function open(entry, initial = 'selected') {
    if (!entry || entry.select.disabled || !entry.select.options.length) return
    if (active === entry) {
      close({ restore: true, focus: false })
      return
    }
    if (active && active !== entry) close({ restore: false, focus: false })

    syncEntry(entry)
    const nodes = optionNodes(entry)
    const first = firstEnabledIndex(nodes)
    if (first < 0) return

    const host = entry.select.closest('dialog, main') || document.body
    if (entry.menu.parentElement !== host) host.append(entry.menu)

    const rect = entry.trigger.getBoundingClientRect()
    const desiredHeight = Math.min(
      MAX_MENU_HEIGHT,
      entry.select.options.length * ITEM_HEIGHT + MENU_PAD,
    )
    const hint = onOpen?.({ select: entry.select, trigger: entry.trigger, rect, desiredHeight })
    expectedViewportHeight = hint?.viewportHeight || 0
    expectedBottomMargin = hint?.bottomMargin ?? 10

    active = entry
    entry.menu.hidden = false
    entry.trigger.setAttribute('aria-expanded', 'true')
    entry.wrapper.classList.add('choice-open')

    let startIndex = entry.select.selectedIndex
    if (initial === 'first') startIndex = first
    else if (initial === 'last') startIndex = lastEnabledIndex(nodes)
    else if (typeof initial === 'number') startIndex = initial
    if (startIndex < 0 || startIndex >= nodes.length || nodes[startIndex].getAttribute('aria-disabled') === 'true') {
      startIndex = first
    }

    positionMenu()
    setHighlight(startIndex, true)
    attachOpenListeners()
  }

  function handleKeydown(entry, e) {
    if (entry.select.disabled) return
    if (active === entry) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close({ restore: true, focus: true })
        return
      }
      if (e.key === 'ArrowUp' && e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        commitActive()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        moveHighlight(1)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        moveHighlight(-1)
        return
      }
      if (e.key === 'PageDown') {
        e.preventDefault()
        e.stopPropagation()
        moveByPage(1)
        return
      }
      if (e.key === 'PageUp') {
        e.preventDefault()
        e.stopPropagation()
        moveByPage(-1)
        return
      }
      if (e.key === 'Home') {
        e.preventDefault()
        e.stopPropagation()
        const first = firstEnabledIndex(optionNodes(entry))
        if (first >= 0) setHighlight(first)
        return
      }
      if (e.key === 'End') {
        e.preventDefault()
        e.stopPropagation()
        const last = lastEnabledIndex(optionNodes(entry))
        if (last >= 0) setHighlight(last)
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        commitActive()
        return
      }
      if (e.key === ' ') {
        e.preventDefault()
        e.stopPropagation()
        if (typeQuery) {
          const match = findMatch(optionNodes(entry), typeQuery + ' ', -1)
          if (match >= 0) {
            typeQuery += ' '
            clearTimeout(typeTimer)
            typeTimer = setTimeout(() => {
              typeQuery = ''
            }, 550)
            setHighlight(match)
            return
          }
        }
        commitActive()
        return
      }
      if (e.key === 'Tab') {
        close({ restore: true, focus: false })
        return
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        const match = typeahead(e.key)
        if (match >= 0) setHighlight(match)
      }
      return
    }

    if (e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      open(entry, 'selected')
      return
    }
    if (e.key === 'Home') {
      e.preventDefault()
      e.stopPropagation()
      open(entry, 'first')
      return
    }
    if (e.key === 'End') {
      e.preventDefault()
      e.stopPropagation()
      open(entry, 'last')
      return
    }
    if (e.key.length === 1 && !e.altKey && e.key !== ' ') {
      const nodes = optionNodes(entry)
      const match = findMatch(nodes, e.key, -1)
      if (match >= 0) {
        e.preventDefault()
        e.stopPropagation()
        typeQuery = e.key.toLowerCase()
        clearTimeout(typeTimer)
        typeTimer = setTimeout(() => {
          typeQuery = ''
        }, 550)
        open(entry, match)
      }
    }
  }

  for (const select of selects) {
    if (!select || select.tagName !== 'SELECT' || entries.has(select)) continue
    const wrapper = select.closest('.choice')
    if (!wrapper) continue

    const baseId = select.id || `wayland-select-${++nextId}`
    const triggerId = `${baseId}-combobox`
    const listboxId = `${baseId}-listbox`

    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.id = triggerId
    trigger.className = 'choice-trigger'
    trigger.setAttribute('role', 'combobox')
    trigger.setAttribute('aria-haspopup', 'listbox')
    trigger.setAttribute('aria-expanded', 'false')
    trigger.setAttribute('aria-controls', listboxId)
    trigger.dataset.for = select.id || baseId

    const valueEl = document.createElement('span')
    valueEl.className = 'choice-value'
    trigger.append(valueEl)

    const menu = document.createElement('div')
    menu.id = listboxId
    menu.className = 'choice-menu'
    menu.setAttribute('role', 'listbox')
    menu.hidden = true

    const entry = {
      select,
      wrapper,
      trigger,
      valueEl,
      menu,
      listboxId,
      signature: '',
      selectedValue: '',
      observer: null,
      cleanup: null,
    }

    select.hidden = true
    select.setAttribute('aria-hidden', 'true')
    select.tabIndex = -1
    wrapper.classList.add('choice-custom')
    select.insertAdjacentElement('afterend', trigger)

    const host = select.closest('dialog, main') || document.body
    host.append(menu)
    syncEntry(entry)

    const onTriggerClick = () => {
      if (select.disabled) return
      trigger.focus({ preventScroll: true })
      open(entry, 'selected')
    }
    const onKeydown = (e) => handleKeydown(entry, e)
    const onMenuMousedown = (e) => {
      e.preventDefault()
    }
    const onMenuMousemove = (e) => {
      const opt = e.target.closest('[role="option"]')
      if (!opt || opt.getAttribute('aria-disabled') === 'true') return
      const idx = Number(opt.dataset.index)
      if (!Number.isNaN(idx) && idx !== activeIndex) setHighlight(idx, false)
    }
    const onMenuClick = (e) => {
      const opt = e.target.closest('[role="option"]')
      if (!opt || opt.getAttribute('aria-disabled') === 'true') return
      commit(entry, opt.dataset.value)
    }
    const onSelectChange = () => syncEntry(entry)

    trigger.addEventListener('click', onTriggerClick)
    trigger.addEventListener('keydown', onKeydown)
    menu.addEventListener('mousedown', onMenuMousedown)
    menu.addEventListener('mousemove', onMenuMousemove)
    menu.addEventListener('click', onMenuClick)
    menu.addEventListener('keydown', onKeydown)
    select.addEventListener('change', onSelectChange)

    const observer = new MutationObserver(() => syncEntry(entry))
    observer.observe(select, {
      attributes: true,
      attributeFilter: ['disabled', 'aria-label', 'aria-labelledby'],
      childList: true,
      subtree: true,
    })
    entry.observer = observer
    entry.cleanup = () => {
      observer.disconnect()
      trigger.removeEventListener('click', onTriggerClick)
      trigger.removeEventListener('keydown', onKeydown)
      menu.removeEventListener('mousedown', onMenuMousedown)
      menu.removeEventListener('mousemove', onMenuMousemove)
      menu.removeEventListener('click', onMenuClick)
      menu.removeEventListener('keydown', onKeydown)
      select.removeEventListener('change', onSelectChange)
      menu.remove()
      trigger.remove()
      wrapper.classList.remove('choice-custom', 'choice-open')
      select.hidden = false
      select.removeAttribute('aria-hidden')
      select.removeAttribute('tabindex')
    }

    entries.set(select, entry)
  }

  return {
    close,
    sync() {
      for (const entry of entries.values()) syncEntry(entry)
    },
    focus(select) {
      const target = typeof select === 'string' ? document.querySelector(select) : select
      const entry = target ? entries.get(target) : null
      ;(entry?.trigger || target)?.focus?.({ preventScroll: true })
    },
    triggerFor(select) {
      const target = typeof select === 'string' ? document.querySelector(select) : select
      return (target && entries.get(target)?.trigger) || null
    },
    isOpen: () => !!active,
    isEnhanced: (select) => entries.has(select),
    destroy() {
      close({ restore: false, focus: false })
      for (const entry of entries.values()) entry.cleanup()
      entries.clear()
    },
  }
}
