const lines = {
  language: '<path d="M2 5h12M8 3v2m3 0c-1 5-4 9-9 12m2-9c1.5 3 3.5 5.3 6.5 7M12 21l5-12 5 12m-8.5-4h7"/>',
  light:
    '<circle cx="12" cy="12" r="4.3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  dark: '<path d="M20.8 14.3A9 9 0 0 1 9.7 3.2a9 9 0 1 0 11.1 11.1Z"/>',
  system: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M12 17v3.5m-4.5 0h9"/>',
  globe:
    '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.2" ry="9.5"/><path d="M2.5 12h19"/>',
  lock: '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14.5v2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  link: '<path d="M10 13.8a4.6 4.6 0 0 0 6.7.2l3-3a4.7 4.7 0 1 0-6.6-6.6l-1.7 1.7M14 10.2a4.6 4.6 0 0 0-6.7-.2l-3 3a4.7 4.7 0 1 0 6.6 6.6l1.7-1.7"/>',
  notes:
    '<path d="M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v10L15 20.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z"/><path d="M15 20v-4a1 1 0 0 1 1-1h4M8 8h8M8 12h5"/>',
  share:
    '<path d="M12 15V3m-4 4 4-4 4 4M7 10H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-2"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.4"/><path d="m16 16 5 5"/>',
  grid: '<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.3"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.3"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.3"/><rect x="14" y="14" width="6.5" height="6.5" rx="1.3"/>',
  filmstrip: '<rect x="2.5" y="3.5" width="19" height="17" rx="2.5"/><path d="M3 14h18M9 14v6M15 14v6"/>',
  list: '<path d="M8 5.5h13M8 12h13M8 18.5h13M3 5.5h.5M3 12h.5M3 18.5h.5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="19" cy="12" r="1.65"/></g>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  play: '<path d="M6.5 4.8a.8.8 0 0 1 1.21-.69l12 7.2a.82.82 0 0 1 0 1.38l-12 7.2a.8.8 0 0 1-1.21-.69Z" fill="currentColor" stroke-width="1.3"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5"/>',
  fullscreen: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
  rename: '<path d="m15 5 4 4M4 20l4.5-1L20 7.5a2.1 2.1 0 0 0 0-3L19.5 4a2.1 2.1 0 0 0-3 0L5 15.5z"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1"/>',
  trash:
    '<path d="M3 6h18M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/>',
  check: '<path d="m4 12 5.5 5.5L20 6"/>',
  agent: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 4.5 1.8c-1 1-2 1.1-2 2.6m0 3.1h.01"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
}
export type Icon = keyof typeof lines
export function icon(name: Icon, size = 18) {
  return (
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    lines[name] +
    '</svg>'
  )
}
