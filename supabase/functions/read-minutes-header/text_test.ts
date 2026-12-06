import assert from 'node:assert/strict';
import { fileKind, hasTypedText, textOfFile } from './text.ts';

Deno.test('only PDF, Word and text files are accepted', () => {
  assert.equal(fileKind('Minutes Dec.PDF'), 'pdf');
  assert.equal(fileKind('minutes.docx'), 'docx');
  assert.equal(fileKind('minutes.txt'), 'txt');
  assert.equal(fileKind('minutes.doc'), null);
  assert.equal(fileKind('photo.jpg'), null);
});

Deno.test('a page of pictures has no typed text', () => {
  assert.equal(hasTypedText('  \n 12 '), false);
  assert.equal(hasTypedText('The trustees met to discuss the wharenui and agreed to get two quotes.'), true);
});

Deno.test('text files are read as they are', async () => {
  const t = await textOfFile('m.txt', new TextEncoder().encode('Trustee hui, wharenui kōrero'));
  assert.equal(t, 'Trustee hui, wharenui kōrero');
});
