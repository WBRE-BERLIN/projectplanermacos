import { describe, expect, it } from 'vitest';
import { explain, readHandover } from '../src/takto';

describe('connection to Takto', () => {
  it('finds words for what went wrong', () => {
    expect(explain('401:invalid_token')).toMatchObject({ keyGone: true, message: expect.stringContaining('neuen erstellen') });
    expect(explain('403:no_organization').keyGone).toBe(true);
    expect(explain('403:planner_required')).toMatchObject({ keyGone: false, message: expect.stringContaining('Admins und Planer') });
    expect(explain('redirect:https://www.example.com/').message).toContain('https://www.example.com/');
    // the project may be there already: never invite to a blind second try
    for (const code of ['lost', '500:', '504:']) expect(explain(code).message).toContain('Sehen Sie erst in Takto nach');
    expect(explain('offline').message).not.toContain('Sehen Sie erst');
    expect(explain('418:teapot').message).toContain('418:teapot');
  });

  it('reads the answer', () => {
    const r = readHandover('https://takto.example.com', {
      project: { id: '0199-a' },
      warnings: [
        { code: 'calendar_free', detail: 12 },
        { code: 'trades_created', detail: 3 },
        { code: 'something_new', detail: 2 },
        { code: 'constructor', detail: 1 },
      ],
    });
    expect(r.url).toBe('https://takto.example.com/projekte/0199-a');
    expect(r.notes).toEqual([
      '3 Gewerke gab es im Standort nicht; sie sind für dieses Projekt angelegt.',
      'Weiterer Hinweis von Takto: something_new (2).',
      'Weiterer Hinweis von Takto: constructor (1).',
    ]);
    expect(() => readHandover('https://x', { hello: 1 })).toThrow('kein Takto');
    expect(() => readHandover('https://x', null)).toThrow('kein Takto');
  });
});
