const idPattern = /^[A-Za-z0-9_-]{10,150}$/;
const sheetsOrigin = 'https://docs.google.com';
const sheetsPath = /^\/spreadsheets\/(?:u\/[0-9]+\/)?d\/([^/?#]+)(?:\/(?:edit|view|preview|copy))?\/?(?:[?#].*)?$/;

export function isSpreadsheetId(value: string): boolean {
  return idPattern.test(value);
}

export function parseSpreadsheetReference(input: string): string | undefined {
  const reference = input.trim();
  if (isSpreadsheetId(reference)) return reference;

  // Check the pasted URL before any normalization can change its host or path.
  if (/[\s\u0000-\u001f\u007f\\]/u.test(reference)) return undefined;
  if (reference.slice(0, sheetsOrigin.length).toLowerCase() !== sheetsOrigin) return undefined;
  const id = sheetsPath.exec(reference.slice(sheetsOrigin.length))?.[1];
  return id && isSpreadsheetId(id) ? id : undefined;
}
