let system
let current = 'system'

export function resolveTheme(theme, systemDark = false) {
  if (theme === 'light' || theme === 'dark') return theme
  return systemDark ? 'dark' : 'light'
}

function paint() {
  document.documentElement.dataset.theme = resolveTheme(current, system.matches)
}

export function applyTheme(appearance) {
  if (!appearance?.theme) return
  current = appearance.theme
  paint()
}

export function startTheme() {
  system = matchMedia('(prefers-color-scheme: dark)')
  paint()
  system.addEventListener('change', paint)
}
