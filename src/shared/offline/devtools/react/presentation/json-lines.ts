/** Colors JSON tokens for the payload view. */
export function jsonLines(value: unknown) {
  const text = JSON.stringify(value, null, 2) ?? 'undefined';
  return text.split('\n').map((line) => {
    const match = line.match(/^(\s*)"([^"]+)": (.*?)(,?)$/);
    if (!match) return [{ text: line, className: 'oq:text-muted' }];
    const value = match[3];
    return [
      { text: match[1], className: '' },
      { text: `"${match[2]}"`, className: 'oq:text-mint' },
      { text: ': ', className: 'oq:text-muted' },
      {
        text: value,
        className: value.startsWith('"')
          ? 'oq:text-[#F5C2E7]'
          : /^(true|false|null)$/.test(value)
            ? 'oq:text-paused'
            : 'oq:text-[#93C5FD]',
      },
      { text: match[4], className: 'oq:text-muted' },
    ];
  });
}
