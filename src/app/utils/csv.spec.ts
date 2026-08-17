import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('parses simple rows', () => {
    expect(parseCsv('a,b,c\n1,2,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
  });

  it('handles quoted fields with commas and quotes', () => {
    expect(parseCsv('key,en\na,"Hello, world!"\nb,"Say ""hi"""')).toEqual([
      ['key', 'en'],
      ['a', 'Hello, world!'],
      ['b', 'Say "hi"'],
    ]);
  });

  it('handles newlines inside quoted fields', () => {
    expect(parseCsv('key,en\na,"line1\nline2"')).toEqual([
      ['key', 'en'],
      ['a', 'line1\nline2'],
    ]);
  });

  it('handles CRLF line endings and drops trailing blank rows', () => {
    expect(parseCsv('a,b\r\n1,2\r\n\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});
