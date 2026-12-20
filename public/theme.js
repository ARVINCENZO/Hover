const roles = ['background', 'foreground', 'accent', 'red', 'green', 'yellow', 'orange', 'magenta', 'cyan']
const hex = /^#[0-9a-f]{6}$/
let system
let current = { theme: 'system' }

// Hover checks Omarchy contrast before sending colours. Without a complete set
// the built-in palette for the theme's light or dark mode applies.
export function resolveTheme({ theme, omarchy } = {}, systemDark = false) {
  if (theme === 'omarchy' && omarchy) {
    const mode = omarchy.dark ? 'dark' : 'light'
    const colors = omarchy.colors
    if (colors && roles.every((r) => hex.test(colors[r])))
      return { mode, colors: Object.fromEntries(roles.map((r) => [r, colors[r]])) }
    return { mode, colors: {} }
  }
  if (theme === 'light' || theme === 'dark') return { mode: theme, colors: {} }
  return { mode: systemDark ? 'dark' : 'light', colors: {} }
}

function paint() {
  const root = document.documentElement
  const resolved = resolveTheme(current, system.matches)
  const { mode } = resolved
  // Keep decision controls on the built-in palette.
  const colors = document.body?.dataset.surface === 'confirm' ? {} : resolved.colors
  const painted = roles.map((r) => colors[r] || '').join()
  if (root.dataset.theme === mode && root.dataset.palette === painted) return
  // Change text and backgrounds together, even on controls with hover transitions.
  root.classList.add('changing-theme')
  root.dataset.theme = mode
  root.dataset.palette = painted
  for (const role of roles) {
    if (colors[role]) root.style.setProperty('--theme-' + role, colors[role])
    else root.style.removeProperty('--theme-' + role)
  }
  void root.offsetWidth
  root.classList.remove('changing-theme')
}

export function applyTheme(appearance) {
  if (!appearance?.theme) return
  current = appearance
  paint()
}

export function startTheme() {
  system = matchMedia('(prefers-color-scheme: dark)')
  paint()
  system.addEventListener('change', paint)
}
