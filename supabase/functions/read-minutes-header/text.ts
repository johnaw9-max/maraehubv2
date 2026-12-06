// Gets the typed text out of a dropped-in minutes file. Typed PDFs, Word (.docx) and plain
// text only. A scan has no typed text, so it returns too little and the caller says so.
import { getDocumentProxy, extractText } from 'npm:unpdf@1.9.1';
import mammoth from 'npm:mammoth@1.8.0';
import { Buffer } from 'node:buffer';

export const MIN_LETTERS = 40;

export function fileKind(fileName: string) {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  return ext === 'pdf' || ext === 'docx' || ext === 'txt' ? ext : null;
}

export function hasTypedText(text: string) {
  return text.replace(/[^\p{L}\p{N}]/gu, '').length >= MIN_LETTERS;
}

export async function textOfFile(fileName: string, bytes: Uint8Array): Promise<string> {
  const kind = fileKind(fileName);
  if (kind === 'txt') return new TextDecoder().decode(bytes);
  if (kind === 'docx') {
    const r = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return String(r.value || '');
  }
  if (kind === 'pdf') {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: false });
    return (text as string[]).map((t) => t.trim()).filter(Boolean).join('\n\n');
  }
  throw new Error('unsupported');
}
