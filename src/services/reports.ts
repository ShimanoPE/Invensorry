type Cell = string | number | null | undefined;

export function formatCsv(rows: Cell[][]) {
  function cell(value: Cell) {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

export function downloadCsv(name: string, rows: Cell[][]) {
  const blob = new Blob(['\uFEFF', formatCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '_' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function reportId(text: string) {
  try {
    const url = new URL(text);
    return (
      url.searchParams.get('report') ||
      url.searchParams.get('scan') ||
      url.searchParams.get('reportLowStock') ||
      (url.pathname.startsWith('/api/quick-report/')
        ? decodeURIComponent(url.pathname.split('/').pop() || '')
        : '')
    );
  } catch {
    return text.trim();
  }
}
