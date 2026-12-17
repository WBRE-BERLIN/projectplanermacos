/** Small line icons, 20 × 20, drawn with the current text colour. */
const PATHS: Record<string, string> = {
  new: 'M5 2.5h7l3.5 3.5v11.5h-10.5zM12 2.5v3.5h3.5',
  template: 'M3 4h14v12H3zM3 8h14M8 8v8',
  open: 'M2.5 16V4.5h5l1.5 2h8.5V16zM2.5 16l2.5-6h13l-2.5 6',
  save: 'M3.5 3.5h10.5l2.5 2.5v10.5h-13zM6.5 3.5v4.5h6v-4.5M6.5 16.5v-5h7v5',
  import: 'M10 3v9m-3.5-3.5 3.5 3.5 3.5-3.5M3.5 13v3.5h13V13',
  refresh: 'M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.2h-3.2',
  export: 'M10 12V3m-3.5 3.5 3.5-3.5 3.5 3.5M3.5 13v3.5h13V13',
  undo: 'M7 5 3.5 8.5 7 12M3.5 8.5h8a4.5 4.5 0 0 1 0 9h-3',
  redo: 'M13 5l3.5 3.5L13 12M16.5 8.5h-8a4.5 4.5 0 0 0 0 9h3',
  task: 'M3 7h11v5H3zM10 15.5h7m-3.5-3.5v7',
  milestone: 'M10 3l6 7-6 7-6-7z',
  summary: 'M3 5h14v3l-2-1.5H5L3 8zM6 12h8M6 15.5h8',
  delete: 'M4 6h12M8 6V3.5h4V6M5.5 6l.8 10.5h7.4l.8-10.5M8.5 9v5M11.5 9v5',
  indent: 'M3 5h14M9 10h8M9 15h8M3 9.5l3 3-3 3',
  outdent: 'M3 5h14M9 10h8M9 15h8M6 9.5l-3 3 3 3',
  up: 'M10 16V4m-4.5 4.5L10 4l4.5 4.5',
  down: 'M10 4v12m-4.5-4.5L10 16l4.5-4.5',
  link: 'M8.5 11.5l3-3M7 13l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7L5 7.6a2.6 2.6 0 0 1 3.7 0M13 7l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7L15 12.4a2.6 2.6 0 0 1-3.7 0',
  unlink: 'M7 13l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7L5 7.6M13 7l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7L15 12.4M4 3l12 14',
  auto: 'M2.5 5h9v4h-9zM6 14h10.5m-3-3 3 3-3 3',
  manual: 'M7.5 2.5h5l-.8 5 2.8 3H5.5l2.8-3zM10 10.5V17',
  info: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 9v5M10 6.2v.3',
  project: 'M3 5.5h14v11H3zM7 5.5V3.5h6v2M3 10h14',
  snapshot: 'M3 6.5h3l1.5-2h5l1.5 2h3v9.5H3zM10 8.5a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z',
  history: 'M3.5 10a6.5 6.5 0 1 0 2-4.7M3.5 3v3.5H7M10 6.5V10l2.5 2',
  gantt: 'M3 4.5h8v3H3zM7 8.5h8v3H7zM10 12.5h7v3h-7z',
  lanes: 'M2.5 4h6v4h-6zM10 4h7.5v4H10zM2.5 12h9v4h-9zM13 12h4.5v4H13z',
  zoomin: 'M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4M9 6.5v5M6.5 9h5',
  zoomout: 'M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4M6.5 9h5',
  fit: 'M3 7V3.5h3.5M17 7V3.5h-3.5M3 13v3.5h3.5M17 13v3.5h-3.5M6.5 8.5h7v3h-7z',
  critical: 'M3 5h6v3H3zM9 8.5h5v3H9zM14 12h3.5v3H14zM9 6.5h2.5v2M14 10h2v2',
  cut: 'M6 14.5a2 2 0 1 0 0 .01M14 14.5a2 2 0 1 0 0 .01M7.3 13 14 3.5M12.7 13 6 3.5',
  copy: 'M7 6.5h9.5v10.5H7zM4 13.5V3h9.5',
  paste: 'M5 4.5h10v12.5H5zM8 3h4v3H8zM7.5 10h5M7.5 13h5',
  recurring: 'M4 9a6 6 0 0 1 10.5-3.5M16 11a6 6 0 0 1-10.5 3.5M14.5 2.5v3h-3M5.5 17.5v-3h3',
  goto: 'M3 10h10m-3.5-3.5L13 10l-3.5 3.5M16.5 4v12',
  inactive: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM4.7 4.7l10.6 10.6',
  split: 'M2.5 7.5h5.5v5H2.5zM12 7.5h5.5v5H12zM9 10h2',
  replace: 'M3 6h9m-3-3 3 3-3 3M17 14H8m3-3-3 3 3 3',
  fields: 'M3 4h14v12H3zM3 8h14M8 4v12M13 4v12',
  search: 'M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4',
  print: 'M5.5 7V3h9v4M5.5 14H3V7h14v7h-2.5M5.5 11.5h9V17h-9z',
  excel: 'M3 4h14v12H3zM3 8h14M3 12h14M8 4v12',
  today: 'M3.5 5h13v11.5h-13zM3.5 8.5h13M7 3v3.5M13 3v3.5M10 11v3',
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? ''} />
    </svg>
  );
}
