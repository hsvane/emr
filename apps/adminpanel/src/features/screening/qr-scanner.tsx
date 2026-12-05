/**
 * QR scanner of the Screening section: the device camera (rear camera on phones), decoded with
 * the browser's `BarcodeDetector` where it exists and with jsQR elsewhere (desktop Windows,
 * iOS Safari). A detected code beeps and is handed over once; a typed code works the same way
 * when there is no camera or the permission is refused.
 */
import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Field } from '@/components/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { beep } from './beep';

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

async function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    const formats = await (
      Ctor as unknown as { getSupportedFormats?: () => Promise<string[]> }
    ).getSupportedFormats?.();
    if (formats && !formats.includes('qr_code')) return null;
    return new Ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

type CameraState = 'starting' | 'live' | 'denied' | 'unavailable' | 'insecure';

/** Milliseconds between two decode attempts (keeps phones cool). */
const SCAN_EVERY_MS = 150;
/** Frames are scaled down to this width before jsQR decodes them. */
const DECODE_WIDTH = 640;

export function QrScanner({
  onCode,
  paused = false,
}: {
  /** A code was read (camera or typed); called once per distinct read. */
  onCode: (code: string) => void;
  /** Keep the camera on but stop reporting (e.g. while the previous scan is being looked up). */
  paused?: boolean;
}) {
  const { t } = useTranslation('screening');
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>('starting');
  const [manual, setManual] = useState('');
  const pausedRef = useRef(paused);
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    pausedRef.current = paused;
    onCodeRef.current = onCode;
  }, [paused, onCode]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    let last = '';
    let lastAt = 0;
    const canvas = document.createElement('canvas');
    const context2d = canvas.getContext('2d', { willReadFrequently: true });

    const report = (code: string) => {
      const now = Date.now();
      // The same card stays in front of the camera for a while: report it once.
      if (code === last && now - lastAt < 4000) return;
      last = code;
      lastAt = now;
      beep();
      onCodeRef.current(code);
    };

    const start = async () => {
      if (!window.isSecureContext) {
        setState('insecure');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setState('unavailable');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch (error) {
        const name = (error as { name?: string }).name;
        setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const element = video.current;
      if (!element) return;
      element.srcObject = stream;
      await element.play().catch(() => undefined);
      setState('live');
      const detector = await nativeDetector();

      const tick = async () => {
        if (stopped) return;
        if (!pausedRef.current && element.readyState >= element.HAVE_CURRENT_DATA) {
          try {
            if (detector) {
              const [found] = await detector.detect(element);
              if (found?.rawValue) report(found.rawValue);
            } else if (context2d && element.videoWidth > 0) {
              const scale = Math.min(1, DECODE_WIDTH / element.videoWidth);
              canvas.width = Math.round(element.videoWidth * scale);
              canvas.height = Math.round(element.videoHeight * scale);
              context2d.drawImage(element, 0, 0, canvas.width, canvas.height);
              const image = context2d.getImageData(0, 0, canvas.width, canvas.height);
              const found = jsQR(image.data, image.width, image.height, {
                inversionAttempts: 'dontInvert',
              });
              if (found?.data) report(found.data);
            }
          } catch {
            // A frame that cannot be read: try the next one.
          }
        }
        timer = window.setTimeout(() => void tick(), SCAN_EVERY_MS);
      };
      void tick();
    };

    void start();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const submitManual = () => {
    const code = manual.trim();
    if (!code) return;
    beep();
    setManual('');
    onCodeRef.current(code);
  };

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-lg bg-black">
        <video
          ref={video}
          muted
          playsInline
          className="aspect-square w-full object-cover sm:aspect-video"
          aria-label={t('scan.camera')}
        />
        {state === 'live' ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[18%] rounded-xl border-4 border-white/80"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-white">
            {t(`scan.state.${state}`)}
          </div>
        )}
      </div>
      {state === 'denied' || state === 'insecure' || state === 'unavailable' ? (
        <Alert variant="destructive">
          <AlertDescription>{t(`scan.help.${state}`)}</AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm text-muted-foreground">{t('scan.hint')}</p>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submitManual();
        }}
      >
        <div className="flex-1">
          <Field label={t('scan.manual')}>
            {(props) => (
              <Input
                {...props}
                className="min-h-11 font-mono"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={64}
                value={manual}
                onChange={(event) => setManual(event.target.value)}
              />
            )}
          </Field>
        </div>
        <Button type="submit" variant="outline" className="min-h-11" disabled={!manual.trim()}>
          {t('scan.use_code')}
        </Button>
      </form>
    </div>
  );
}
