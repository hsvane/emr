/** The XHR uploader of the file manager (spec §11.5): headers, progress, Problem Details. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { REQUESTED_WITH_HEADER, REQUESTED_WITH_VALUE } from '@mjolnir/api-client';

import { uploadFile } from '@/features/files/api';
import { isApiError } from '@/lib/request';

class FakeXhr {
  static instances: FakeXhr[] = [];
  method = '';
  url = '';
  withCredentials = false;
  responseType = '';
  status = 0;
  response: unknown = null;
  responseURL = '';
  headers: Record<string, string> = {};
  body: FormData | null = null;
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.instances.push(this);
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: FormData) {
    this.body = body;
  }
  abort() {
    this.onabort?.();
  }
  respond(status: number, response: unknown) {
    this.status = status;
    this.response = response;
    this.responseURL = this.url;
    this.onload?.();
  }
}

describe('uploadFile', () => {
  beforeEach(() => {
    FakeXhr.instances = [];
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('posts multipart with the panel headers and reports progress', async () => {
    const progress: number[] = [];
    const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    const pending = uploadFile(file, { visibility: 'public', onProgress: (p) => progress.push(p) });
    const xhr = FakeXhr.instances[0]!;
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('http://localhost/api/v1/files');
    expect(xhr.withCredentials).toBe(true);
    expect(xhr.headers[REQUESTED_WITH_HEADER]).toBe(REQUESTED_WITH_VALUE);
    expect(xhr.headers['Accept-Language']).toBe('en');
    expect(xhr.body?.get('visibility')).toBe('public');
    expect(xhr.body?.get('file')).toBeInstanceOf(File);
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 4 } as ProgressEvent);
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 4, total: 4 } as ProgressEvent);
    xhr.respond(201, { id: 'f1', originalName: 'hello.txt' });
    await expect(pending).resolves.toMatchObject({ id: 'f1' });
    expect(progress).toEqual([0.5, 1]);
  });

  it('rejects with an ApiError when the API answers with a Problem', async () => {
    const pending = uploadFile(new File(['x'], 'x.bin'));
    FakeXhr.instances[0]!.respond(415, {
      type: 'about:blank',
      title: 'Unsupported media type',
      status: 415,
      code: 'unsupported_media_type',
    });
    await expect(pending).rejects.toSatisfy((error) => isApiError(error, 'unsupported_media_type'));
  });

  it('aborts through the signal', async () => {
    const controller = new AbortController();
    const pending = uploadFile(new File(['x'], 'x.bin'), { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
