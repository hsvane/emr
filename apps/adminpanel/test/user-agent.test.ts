import { describe, expect, it } from 'vitest';

import { describeUserAgent } from '@/lib/user-agent';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const EDGE = `${CHROME} Edg/140.0.0.0`;

describe('describeUserAgent', () => {
  it('tells Chrome and Edge apart on the same machine', () => {
    expect(describeUserAgent(CHROME)).toBe('Chrome · Windows');
    expect(describeUserAgent(EDGE)).toBe('Edge · Windows');
  });

  it('recognises other browsers and systems, and gives up on unknown agents', () => {
    expect(
      describeUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari · iOS');
    expect(
      describeUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0'),
    ).toBe('Firefox · Linux');
    expect(describeUserAgent('curl/8.9.1')).toBeNull();
    expect(describeUserAgent(null)).toBeNull();
  });
});
