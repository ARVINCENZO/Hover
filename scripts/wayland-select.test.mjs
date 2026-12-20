import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WAYLAND_SELECT_IDS,
  affectedWaylandSelects,
  installWaylandSelects,
  placeSelectMenu,
} from '../public/wayland-select.js'

test('Floating widget controls dropdown always drops below trigger inside expanded card', () => {
  const box = placeSelectMenu({
    rect: { left: 11, top: 90, bottom: 138, width: 221, height: 48 },
    viewportWidth: 472,
    viewportHeight: 492,
    desiredHeight: 310,
    preferDown: true,
    bottomMargin: 42,
  })
  assert.equal(box.direction, 'down')
  assert.equal(box.top, 142)
  assert.equal(box.bottom, null)
  assert.equal(box.left, 11)
  assert.equal(box.width, 221)
  assert.equal(box.maxHeight, 310)
})

test('Console header model dropdown drops strictly downward below top bar', () => {
  const box = placeSelectMenu({
    rect: { left: 410, top: 14, bottom: 48, width: 210, height: 34 },
    viewportWidth: 1120,
    viewportHeight: 760,
    desiredHeight: 310,
    preferDown: true,
  })
  assert.equal(box.direction, 'down')
  assert.equal(box.top, 52)
  assert.equal(box.bottom, null)
  assert.equal(box.maxHeight, 310)
})

test('Placement clamps horizontal overflow and tight vertical height inside viewport', () => {
  const box = placeSelectMenu({
    rect: { left: 300, top: 120, bottom: 156, width: 140, height: 36 },
    viewportWidth: 320,
    viewportHeight: 240,
    desiredHeight: 310,
    preferDown: true,
    bottomMargin: 10,
  })
  assert.equal(box.direction, 'down')
  assert.equal(box.width, 196)
  assert.equal(box.left, 116)
  assert.equal(box.top, 160)
  assert.equal(box.maxHeight, 74)
})

test('Only the affected Wayland widget and console header selects are eligible', () => {
  assert.deepEqual(WAYLAND_SELECT_IDS.widget, ['widget-planner', 'widget-voice'])
  assert.deepEqual(WAYLAND_SELECT_IDS.console, ['vessel'])

  const nodes = new Map(
    ['widget-planner', 'widget-voice', 'chat-picker', 'vessel', 'planner', 'theme'].map((id) => [
      id,
      { id, tagName: 'SELECT' },
    ]),
  )
  const root = { getElementById: (id) => nodes.get(id) || null }

  assert.deepEqual(
    affectedWaylandSelects('widget', root).map((el) => el.id),
    ['widget-planner', 'widget-voice'],
  )
  assert.deepEqual(
    affectedWaylandSelects('console', root).map((el) => el.id),
    ['vessel'],
  )
  assert.deepEqual(affectedWaylandSelects('confirm', root), [])
  assert.deepEqual(affectedWaylandSelects('overlay', root), [])
})

// Minimal DOM harness so non-interference, keyboard nav, and ARIA semantics
// run offline under `npm test` without requiring browser binaries.
function createFakeEnv() {
  class FakeEvent {
    constructor(type, opts = {}) {
      this.type = type
      this.bubbles = !!opts.bubbles
      this.key = opts.key || ''
      this.ctrlKey = !!opts.ctrlKey
      this.metaKey = !!opts.metaKey
      this.altKey = !!opts.altKey
      this.target = opts.target || null
      this.defaultPrevented = false
      this.propagationStopped = false
    }
    preventDefault() {
      this.defaultPrevented = true
    }
    stopPropagation() {
      this.propagationStopped = true
    }
  }

  class FakeClassList {
    constructor(el) {
      this.el = el
      this.set = new Set()
    }
    add(...names) {
      for (const n of names) if (n) this.set.add(n)
    }
    remove(...names) {
      for (const n of names) this.set.delete(n)
    }
    toggle(name, force) {
      const on = force === undefined ? !this.set.has(name) : !!force
      if (on) this.set.add(name)
      else this.set.delete(name)
      return on
    }
    contains(name) {
      return this.set.has(name)
    }
  }

  let activeElement = null
  const listenersLog = { document: [], window: [] }

  class FakeElement {
    constructor(tagName, id = '') {
      this.tagName = tagName.toUpperCase()
      this.id = id
      this.attrs = new Map()
      this.dataset = {}
      this.style = {}
      this.classList = new FakeClassList(this)
      this.children = []
      this.parentElement = null
      this.hidden = false
      this.disabled = false
      this.tabIndex = 0
      this.listeners = new Map()
      this._text = ''
      this._innerHTML = ''
      this.rect = { left: 12, top: 90, bottom: 138, width: 220, height: 48 }
    }
    set className(v) {
      this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean))
    }
    get className() {
      return [...this.classList.set].join(' ')
    }
    get isConnected() {
      let cur = this
      while (cur) {
        if (cur === document.body) return true
        cur = cur.parentElement
      }
      return false
    }
    get textContent() {
      if (this.children.length) return this.children.map((c) => c.textContent).join('')
      return this._text
    }
    set textContent(v) {
      this.children = []
      this._text = String(v ?? '')
    }
    get innerHTML() {
      return this._innerHTML
    }
    set innerHTML(html) {
      this._innerHTML = String(html)
      this.children = []
      // Parse rendered role="option" divs for unit assertions.
      const optionRe =
        /<div class="choice-option" role="option" id="([^"]+)" data-index="(\d+)" data-value="([^"]*)" aria-selected="(true|false)"( aria-disabled="true")?><span>([^<]*)<\/span>/g
      for (const m of this._innerHTML.matchAll(optionRe)) {
        const opt = new FakeElement('div', m[1])
        opt.classList.add('choice-option')
        opt.setAttribute('role', 'option')
        opt.dataset.index = m[2]
        opt.dataset.value = m[3]
        opt.setAttribute('aria-selected', m[4])
        if (m[5]) opt.setAttribute('aria-disabled', 'true')
        opt.textContent = m[6]
        this.append(opt)
      }
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v))
      if (k === 'id') this.id = String(v)
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null
    }
    removeAttribute(k) {
      this.attrs.delete(k)
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n.parentElement) {
          n.parentElement.children = n.parentElement.children.filter((c) => c !== n)
        }
        n.parentElement = this
        this.children.push(n)
      }
    }
    insertAdjacentElement(pos, el) {
      if (pos === 'afterend' && this.parentElement) {
        const idx = this.parentElement.children.indexOf(this)
        el.parentElement = this.parentElement
        this.parentElement.children.splice(idx + 1, 0, el)
      }
    }
    remove() {
      if (!this.parentElement) return
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this)
      this.parentElement = null
    }
    contains(other) {
      let cur = other
      while (cur) {
        if (cur === this) return true
        cur = cur.parentElement
      }
      return false
    }
    closest(selector) {
      let cur = this
      while (cur) {
        if (matches(cur, selector)) return cur
        cur = cur.parentElement
      }
      return null
    }
    querySelectorAll(selector) {
      const out = []
      const walk = (node) => {
        for (const child of node.children) {
          if (matches(child, selector)) out.push(child)
          walk(child)
        }
      }
      walk(this)
      return out
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null
    }
    getBoundingClientRect() {
      return this.rect
    }
    getClientRects() {
      return this.hidden ? [] : [this.rect]
    }
    focus() {
      activeElement = this
    }
    scrollIntoView() {}
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 1 : 0}`
      if (!this.listeners.has(key)) this.listeners.set(key, [])
      this.listeners.get(key).push(fn)
    }
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 1 : 0}`
      const arr = this.listeners.get(key)
      if (arr) this.listeners.set(key, arr.filter((f) => f !== fn))
    }
    dispatchEvent(e) {
      if (!e.target) e.target = this
      const invoke = (target, capture) => {
        const arr = [...(target.listeners.get(`${e.type}:${capture ? 1 : 0}`) || [])]
        for (const fn of arr) fn(e)
      }
      const chain = []
      let cur = this
      while (cur) {
        chain.push(cur)
        cur = cur.parentElement
      }
      for (let i = chain.length - 1; i >= 0; i--) {
        if (e.propagationStopped) break
        invoke(chain[i], true)
      }
      for (let i = 0; i < chain.length; i++) {
        if (e.propagationStopped) break
        invoke(chain[i], false)
        if (!e.bubbles) break
      }
      return !e.defaultPrevented
    }
  }

  class FakeSelect extends FakeElement {
    constructor(id, ariaLabel, items) {
      super('select', id)
      if (ariaLabel) this.setAttribute('aria-label', ariaLabel)
      this.options = items.map(([value, text, disabled = false]) => ({
        value,
        textContent: text,
        disabled,
      }))
      this._selectedIndex = 0
    }
    get selectedIndex() {
      return this._selectedIndex
    }
    set selectedIndex(i) {
      this._selectedIndex = i
    }
    get value() {
      return this.options[this._selectedIndex]?.value ?? ''
    }
    set value(v) {
      const idx = this.options.findIndex((o) => o.value === v)
      if (idx >= 0) this._selectedIndex = idx
    }
    get selectedOptions() {
      const opt = this.options[this._selectedIndex]
      return opt ? [opt] : []
    }
  }

  function matches(el, selector) {
    if (selector === '.choice') return el.classList.contains('choice')
    if (selector === 'dialog') return el.tagName === 'DIALOG'
    if (selector === '[role="option"]') return el.getAttribute('role') === 'option'
    if (selector.startsWith('#')) return el.id === selector.slice(1)
    return false
  }

  const body = new FakeElement('body')
  const document = {
    body,
    listeners: new Map(),
    get activeElement() {
      return activeElement
    },
    createElement: (tag) => new FakeElement(tag),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 1 : 0}`
      if (!this.listeners.has(key)) this.listeners.set(key, [])
      this.listeners.get(key).push(fn)
      listenersLog.document.push({ op: 'add', type, capture: !!capture, fn })
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${capture ? 1 : 0}`
      const arr = this.listeners.get(key)
      if (arr) this.listeners.set(key, arr.filter((f) => f !== fn))
      listenersLog.document.push({ op: 'remove', type, capture: !!capture, fn })
    },
    activeListenerCount() {
      let n = 0
      for (const arr of this.listeners.values()) n += arr.length
      return n
    },
    dispatch(type, e) {
      for (const capture of [true, false]) {
        const arr = [...(this.listeners.get(`${type}:${capture ? 1 : 0}`) || [])]
        for (const fn of arr) fn(e)
      }
    },
  }
  const window = {
    innerWidth: 472,
    innerHeight: 232,
    listeners: new Map(),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, [])
      this.listeners.get(type).push(fn)
      listenersLog.window.push({ op: 'add', type, fn })
    },
    removeEventListener(type, fn) {
      const arr = this.listeners.get(type)
      if (arr) this.listeners.set(type, arr.filter((f) => f !== fn))
      listenersLog.window.push({ op: 'remove', type, fn })
    },
    activeListenerCount() {
      let n = 0
      for (const arr of this.listeners.values()) n += arr.length
      return n
    },
  }
  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb
    }
    observe() {}
    disconnect() {}
  }

  return { document, window, FakeElement, FakeSelect, FakeEvent, FakeMutationObserver, listenersLog }
}

function withFakeDom(fn) {
  const env = createFakeEnv()
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    Event: globalThis.Event,
    MutationObserver: globalThis.MutationObserver,
  }
  globalThis.document = env.document
  globalThis.window = env.window
  globalThis.Event = env.FakeEvent
  globalThis.MutationObserver = env.FakeMutationObserver
  try {
    return fn(env)
  } finally {
    globalThis.document = prev.document
    globalThis.window = prev.window
    globalThis.Event = prev.Event
    globalThis.MutationObserver = prev.MutationObserver
  }
}

test('No document or window listeners are attached when closed, and all open listeners detach on close', () => {
  withFakeDom((env) => {
    const wrap = new env.FakeElement('span')
    wrap.classList.add('choice')
    const select = new env.FakeSelect('widget-planner', 'Execution model', [
      ['codex', 'Codex · ChatGPT'],
      ['claude', 'Claude · Subscription'],
      ['local', 'Local model'],
    ])
    wrap.append(select)
    env.document.body.append(wrap)

    const unaffectedWrap = new env.FakeElement('span')
    unaffectedWrap.classList.add('choice')
    const unaffected = new env.FakeSelect('chat-picker', 'Chat history', [['1', 'Current chat']])
    unaffectedWrap.append(unaffected)
    env.document.body.append(unaffectedWrap)

    const ctrl = installWaylandSelects({ selects: [select] })
    assert.equal(ctrl.isEnhanced(select), true)
    assert.equal(ctrl.isEnhanced(unaffected), false)
    assert.equal(unaffected.hidden, false)
    assert.equal(env.document.activeListenerCount(), 0)
    assert.equal(env.window.activeListenerCount(), 0)

    const trigger = ctrl.triggerFor(select)
    assert.equal(trigger.getAttribute('role'), 'combobox')
    assert.equal(trigger.getAttribute('aria-haspopup'), 'listbox')
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(trigger.getAttribute('aria-controls'), 'widget-planner-listbox')
    assert.equal(trigger.getAttribute('aria-label'), 'Execution model')
    assert.equal(trigger.getAttribute('aria-activedescendant'), null)

    // Opening attaches only transient dismiss/reposition listeners.
    trigger.dispatchEvent(new env.FakeEvent('click', { bubbles: true }))
    assert.equal(ctrl.isOpen(), true)
    assert.equal(trigger.getAttribute('aria-expanded'), 'true')
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'widget-planner-listbox-opt-0')
    assert(env.document.activeListenerCount() > 0)
    assert(env.window.activeListenerCount() > 0)

    // Closing removes every document and window listener immediately.
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'Escape', bubbles: true }))
    assert.equal(ctrl.isOpen(), false)
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(trigger.getAttribute('aria-activedescendant'), null)
    assert.equal(env.document.activeListenerCount(), 0)
    assert.equal(env.window.activeListenerCount(), 0)

    // Escape while closed must bubble untouched so the parent surface can handle it.
    const escClosed = new env.FakeEvent('keydown', { key: 'Escape', bubbles: true })
    trigger.dispatchEvent(escClosed)
    assert.equal(escClosed.defaultPrevented, false)
    assert.equal(escClosed.propagationStopped, false)

    ctrl.destroy()
    assert.equal(select.hidden, false)
    assert.equal(select.getAttribute('aria-hidden'), null)
  })
})

test('Keyboard navigation, disabled skipping, typeahead, Enter/Space commit, Escape and Tab focus', () => {
  withFakeDom((env) => {
    const wrap = new env.FakeElement('span')
    wrap.classList.add('choice')
    const select = new env.FakeSelect('vessel', 'Active execution model', [
      ['gemini', 'Gemini 4 Neon · API'],
      ['carbon', 'Gemini 4 Carbon · API', true],
      ['codex', 'Codex · ChatGPT'],
      ['claude', 'Claude · Subscription'],
      ['local', 'Local model'],
    ])
    wrap.append(select)
    env.document.body.append(wrap)

    const changes = []
    select.addEventListener('change', () => changes.push(select.value))

    const openCalls = []
    const closeCalls = []
    const ctrl = installWaylandSelects({
      selects: [select],
      onOpen: (info) => openCalls.push(info),
      onClose: (info) => closeCalls.push(info),
    })
    const trigger = ctrl.triggerFor(select)
    trigger.focus()

    // Open with ArrowDown: starts on selected option 0.
    const openEv = new env.FakeEvent('keydown', { key: 'ArrowDown', bubbles: true })
    trigger.dispatchEvent(openEv)
    assert.equal(openEv.defaultPrevented, true)
    assert.equal(openEv.propagationStopped, true)
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-0')

    // ArrowDown skips disabled option 1 and highlights option 2 (Codex).
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-2')

    // End jumps to last enabled option (4); Home jumps back to first enabled option (0).
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'End', bubbles: true }))
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-4')
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'Home', bubbles: true }))
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-0')

    // Typeahead 'c' matches Codex, repeated 'c' cycles to Claude.
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'c', bubbles: true }))
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-2')
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'c', bubbles: true }))
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-3')

    // Enter commits Claude, fires change, closes listbox, and keeps focus on trigger.
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'Enter', bubbles: true }))
    assert.equal(ctrl.isOpen(), false)
    assert.equal(select.value, 'claude')
    assert.deepEqual(changes, ['claude'])
    assert.equal(trigger.textContent, 'Claude · Subscription')
    assert.equal(env.document.activeElement, trigger)

    // Space opens, ArrowDown highlights Local model, Space commits it.
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: ' ', bubbles: true }))
    assert.equal(ctrl.isOpen(), true)
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-3')
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-4')
    trigger.dispatchEvent(new env.FakeEvent('keydown', { key: ' ', bubbles: true }))
    assert.equal(ctrl.isOpen(), false)
    assert.equal(select.value, 'local')
    assert.deepEqual(changes, ['claude', 'local'])

    // Tab and Option+Tab close without preventing default or committing an unconfirmed highlight.
    for (const tabInit of [
      { key: 'Tab', bubbles: true },
      { key: 'Tab', altKey: true, bubbles: true },
    ]) {
      trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'Enter', bubbles: true }))
      trigger.dispatchEvent(new env.FakeEvent('keydown', { key: 'ArrowUp', bubbles: true }))
      assert.equal(trigger.getAttribute('aria-activedescendant'), 'vessel-listbox-opt-3')
      const tabEv = new env.FakeEvent('keydown', tabInit)
      trigger.dispatchEvent(tabEv)
      assert.equal(ctrl.isOpen(), false)
      assert.equal(tabEv.defaultPrevented, false)
      assert.equal(tabEv.propagationStopped, false)
      assert.equal(select.value, 'local')
    }

    // Outside pointerdown closes without preventing default or pulling focus.
    const outside = new env.FakeElement('button', 'other-button')
    env.document.body.append(outside)
    trigger.dispatchEvent(new env.FakeEvent('click', { bubbles: true }))
    assert.equal(ctrl.isOpen(), true)
    outside.focus()
    const outPointer = new env.FakeEvent('pointerdown', { target: outside, bubbles: true })
    env.document.dispatch('pointerdown', outPointer)
    assert.equal(ctrl.isOpen(), false)
    assert.equal(outPointer.defaultPrevented, false)
    assert.equal(env.document.activeElement, outside)
    assert.equal(openCalls.length, 5)
    assert.equal(closeCalls.length, 5)

    ctrl.destroy()
  })
})
