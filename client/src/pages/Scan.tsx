import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import QrScanner from 'qr-scanner';
import { parseReceiptQr } from '../../../shared/src/receiptQr.ts';
import type { ScanPrefill } from './ExpenseForm.tsx';

type CameraState = 'starting' | 'running' | 'denied' | 'unavailable';

export default function Scan() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const handledRef = useRef(false);
  const [camera, setCamera] = useState<CameraState>('starting');
  const [message, setMessage] = useState<string | null>(null);

  function handle(text: string) {
    if (handledRef.current) return;
    handledRef.current = true;
    scannerRef.current?.stop();
    navigator.vibrate?.(80);
    const r = parseReceiptQr(text);
    const scan: ScanPrefill = { amountCents: r.amountCents, date: r.date, tin: r.tin, qrRaw: r.raw };
    navigate('/add', { replace: true, state: { scan } });
  }

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    const scanner = new QrScanner(video, (result) => handle(result.data), {
      preferredCamera: 'environment',
      highlightScanRegion: true,
      highlightCodeOutline: true,
      maxScansPerSecond: 8,
      returnDetailedScanResult: true,
    });
    scannerRef.current = scanner;
    (async () => {
      if (!(await QrScanner.hasCamera())) {
        if (!cancelled) setCamera('unavailable');
        return;
      }
      try {
        await scanner.start();
        if (!cancelled) setCamera('running');
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : String(err);
        setCamera(/NotAllowed|Permission|denied/i.test(name) ? 'denied' : 'unavailable');
      }
    })();
    return () => {
      cancelled = true;
      scanner.destroy();
      scannerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function fromPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMessage(null);
    try {
      const result = await QrScanner.scanImage(file, { returnDetailedScanResult: true });
      handle(result.data);
    } catch {
      setMessage(t('scan.notFound'));
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('scan.title')}</h1>
      <p className="text-slate-600">{t('scan.hint')}</p>

      <div className="relative overflow-hidden rounded-2xl bg-black" style={{ aspectRatio: '1 / 1' }}>
        <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
        {camera !== 'running' && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-white">
            {camera === 'starting' ? t('common.loading') : camera === 'denied' ? t('scan.cameraDenied') : t('scan.noCamera')}
          </div>
        )}
      </div>

      {message && (
        <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-800">
          {message}
        </p>
      )}

      <label className="btn-secondary w-full cursor-pointer">
        📷 {t('scan.choosePhoto')}
        <input type="file" accept="image/*" className="sr-only" onChange={fromPhoto} />
      </label>
      <Link to="/add" replace className="btn-secondary w-full">
        {t('scan.enterManually')}
      </Link>
    </div>
  );
}
